'use strict';

const COUPLE_SKILLS = [6001, 6002, 6003, 6004];
const PROPOSAL_TTL = 60000;
const FORCED_DIVORCE_FEE = 2000000;
const { requiredExp } = require('./progression.cjs');
const REQUEST_LENGTHS = new Map([[880, 4], [885, 8], [887, 9], [889, 0], [895, 1]]);

module.exports = function ({ send, clients, save, roles = () => [], notice, inventory, stats,
  scenes = new Map(), settle = () => {} }) {
  const proposals = new Map();
  let closed = false;
  const distance = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  const online = ws => !!(ws?.ready && ws.role && clients.has(ws)
    && (ws.readyState === undefined || ws.readyState === 1));
  const find = id => [...clients].find(ws => online(ws) && ws.role.id === id);
  const validId = id => Number.isInteger(id) && id > 0 && id <= 0x7fffffff;
  const validJade = id => Number.isInteger(id) && id >= 0 && id <= 0x7fffffff;
  const failure = msg => ({ ok: false, msg });

  // Delivery is best effort after committing state. A closing socket cannot
  // undo a saved marriage or stop expiry/disconnect cleanup for other players.
  function emit(ws, id, build) {
    if (!online(ws)) return;
    try { send(ws, id, build); } catch { /* Reconnect will refresh state. */ }
  }
  function notify(ws, msg) {
    if (!online(ws)) return;
    try {
      if (notice) notice(ws, msg);
      else emit(ws, 112, w => w.u8(1).str(msg));
    } catch { /* A failed notice must not interrupt state cleanup. */ }
  }

  // Publish replacement objects so rollback restores original descriptors,
  // object identities, absent fields and throwing setters for both roles.
  function atomic(participants, change, transactionRole) {
    const keys = ['spouse', 'known', 'combat', 'copper', 'inventory', 'wallet'];
    const before = participants.map(role => keys.map(key => Object.getOwnPropertyDescriptor(role, key)));
    try {
      if (transactionRole && inventory) inventory.transaction(transactionRole, change);
      else { change(); save(); }
    }
    catch (error) {
      participants.forEach((role, i) => keys.forEach((key, j) => {
        if (before[i][j]) Object.defineProperty(role, key, before[i][j]);
        else delete role[key];
      }));
      throw error;
    }
  }

  const guildName = role => typeof role.guild === 'string' ? role.guild : role.guild?.name || '';
  function writeIdentity(w, role) {
    w.i32(role.id).u8(role.head || 1).str(role.name).u16(role.level || 1)
      .str(guildName(role)).u8(role.party || 0);
  }
  function writeJade(w, jadeId) {
    // Jade ownership, skills and rewards require the deferred wedding data.
    w.i32(jadeId).i32(0).i32(0).i32(0).i32(0);
  }
  function spouseRole(role) {
    return role.spouse && (find(role.spouse.id)?.role || roles().find(other => other.id === role.spouse.id));
  }
  function snapshot(ws, disconnected) {
    if (!online(ws)) return;
    const r = ws.role, spouse = r.spouse, other = spouseRole(r);
    const peer = spouse && find(spouse.id), present = peer && peer !== disconnected;
    const skills = spouse ? COUPLE_SKILLS.filter(id => r.known?.[id]) : [];
    const pair = spouse ? [r, other || { id: spouse.id, name: spouse.name }].sort((a, b) =>
      (a.sex === 1) - (b.sex === 1) || a.id - b.id) : [];
    emit(ws, 898, w => {
      w.i32(spouse?.id || 0).str(spouse?.name || '').i32(spouse?.jadeId || 0)
        .i32(spouse?.jadeId || 0).i32(0)
        .u8(present ? 1 | (peer.role.scene === r.scene ? 2 : 0) : 0).i32(0).u8(skills.length);
      for (const id of skills) w.i32(id);
      w.str(pair[0]?.name || '').str(pair[1]?.name || '').f64(spouse?.marriedAt || 0).u8(other?.head || 0);
    });
  }
  function info(ws) {
    const r = ws.role, other = spouseRole(r);
    emit(ws, 890, w => {
      w.i32(r.spouse?.jadeId || 0);
      if (!other || other.spouse?.id !== r.id) { w.u8(0); return; }
      const s = stats ? stats(other) : { hp: other.combat?.hp || 0, atk: 0, def: 0, crit: 0, dodge: 0 };
      w.u8(2).i32(other.id).str(other.name).u16(other.level || 1).u8(other.party || 0)
        .u8(other.head || 1).str(guildName(other)).str(other.spouse.name)
        .f64(other.exp || 0).f64(requiredExp(other.level || 1))
        .i32(Math.min(other.combat?.hp ?? s.hp, s.hp)).i32(s.hp).i32(s.atk).i32(s.def)
        .f64(s.crit).f64(s.dodge).i32(other.spouse.jadeId || 0)
        .i32(other.scene).str(scenes.get(other.scene)?.name || '');
      for (let i = 0; i < 4; i++) w.f64(other.points?.[i] || 0);
    });
  }
  function refresh(ws) {
    snapshot(ws);
    if (online(ws)) try { settle(ws); } catch { /* State is already saved. */ }
  }

  function remove(proposal, message, except) {
    if (proposals.get(proposal.key) !== proposal) return;
    proposals.delete(proposal.key);
    clearTimeout(proposal.timer);
    if (message) for (const ws of [proposal.from, proposal.to]) {
      if (ws !== except) notify(ws, message);
    }
  }
  function sweep(now = Date.now()) {
    for (const proposal of proposals.values()) {
      if (proposal.expiresAt <= now) remove(proposal, 'Lời cầu hôn đã hết hạn.');
    }
  }
  function clearFor(ids, message, except) {
    for (const proposal of proposals.values()) {
      if (ids.includes(proposal.fromRole.id) || ids.includes(proposal.toRole.id)) remove(proposal, message, except);
    }
  }

  function eligible(ws, targetId) {
    if (closed || !online(ws) || !validId(targetId)) return failure('Người chơi không hợp lệ.');
    const r = ws.role;
    if (r.id === targetId) return failure('Không thể tự kết hôn với chính mình.');
    if (r.spouse) return failure('Bạn đã có phối ngẫu.');
    const target = find(targetId);
    if (!target) return failure('Người chơi không online.');
    if (target.role.spouse) return failure('Đối phương đã có phối ngẫu.');
    if (target.role.scene !== r.scene || !Number.isFinite(distance(r, target.role)) || distance(r, target.role) > 6) {
      return failure('Đối phương ở quá xa.');
    }
    return { ok: true, target };
  }

  function propose(ws, targetId, jadeId = 0) {
    sweep();
    const result = eligible(ws, targetId);
    if (!result.ok) return result;
    if (!validJade(jadeId)) return failure('Ngọc định tình không hợp lệ.');
    const target = result.target, key = `${targetId}:${ws.role.id}`;
    const previous = proposals.get(key);
    if (previous) remove(previous);
    const proposal = { key, from: ws, to: target, fromRole: ws.role, toRole: target.role,
      jadeId, expiresAt: Date.now() + PROPOSAL_TTL };
    proposal.timer = setTimeout(() => remove(proposal, 'Lời cầu hôn đã hết hạn.'), PROPOSAL_TTL);
    proposal.timer.unref?.();
    proposals.set(key, proposal);
    emit(target, 886, w => { writeIdentity(w, ws.role); writeJade(w, jadeId); w.u16(PROPOSAL_TTL / 1000); });
    return { ok: true, msg: `Đã gửi lời cầu hôn tới ${target.role.name}.` };
  }

  function pending(ws, fromId, jadeId) {
    sweep();
    const proposal = proposals.get(`${ws?.role?.id}:${fromId}`);
    if (!proposal || !online(ws) || proposal.to !== ws || proposal.toRole !== ws.role
      || !online(proposal.from) || proposal.fromRole !== proposal.from.role) return null;
    if (jadeId !== undefined && jadeId !== proposal.jadeId) return null;
    return proposal;
  }

  function accept(ws, fromId, jadeId) {
    const proposal = pending(ws, fromId, jadeId);
    if (!proposal) return failure('Lời cầu hôn đã hết hạn hoặc không hợp lệ.');
    remove(proposal);
    const result = eligible(ws, fromId);
    if (!result.ok) return result;
    const r = ws.role, peer = proposal.from, marriedAt = Date.now();
    const participants = [r, peer.role];
    const known = participants.map(role => {
      const next = { ...role.known };
      for (const id of COUPLE_SKILLS) next[id] ||= { level: 1, slot: 0 };
      return next;
    });
    atomic(participants, () => {
      r.spouse = { id: peer.role.id, name: peer.role.name, marriedAt, jadeId: proposal.jadeId };
      peer.role.spouse = { id: r.id, name: r.name, marriedAt, jadeId: proposal.jadeId };
      participants.forEach((role, i) => { role.known = known[i]; });
    });
    clearFor([r.id, peer.role.id], 'Lời cầu hôn đã hủy vì một người đã kết hôn.');
    for (const [self, other] of [[ws, peer], [peer, ws]]) {
      emit(self, 888, w => w.u8(other.role.head || 1).str(other.role.name).u8(self.role.head || 1));
      refresh(self);
    }
    const msg = `[Thế Giới] Chúc mừng đôi uyên ương ${r.name} và ${peer.role.name} đã kết duyên phu thê, bách niên giai lão!`;
    for (const client of clients) {
      emit(client, 108, w => w.u8(1).u32(0).str('Hệ Thống').str(msg));
      notify(client, msg);
    }
    return { ok: true };
  }

  function cancel(ws, fromId, jadeId) {
    const proposal = pending(ws, fromId, jadeId);
    if (!proposal) return failure('Không có lời cầu hôn hợp lệ để từ chối.');
    remove(proposal, `${ws.role.name} đã từ chối lời cầu hôn.`);
    return { ok: true };
  }

  function divorce(ws, mode = 0) {
    const r = ws?.role;
    if (!online(ws) || !r.spouse) return failure('Bạn chưa kết hôn.');
    if (mode !== 0 && mode !== 1) return failure('Chế độ ly hôn không hợp lệ.');
    const fee = mode === 1 ? FORCED_DIVORCE_FEE : 0;
    if (fee && (!Number.isSafeInteger(r.copper) || r.copper < fee)) return failure('Cần 2.000.000 đồng để cưỡng chế ly hôn.');
    const { id: spouseId, name: spouseName } = r.spouse;
    const peer = find(spouseId), other = peer?.role || roles().find(role => role.id === spouseId);
    // Do not let a corrupt one-way legacy relation dissolve another marriage.
    const participants = other?.spouse?.id === r.id ? [r, other] : [r];
    const known = participants.map(role => {
      const next = { ...role.known };
      for (const id of COUPLE_SKILLS) delete next[id];
      return next;
    });
    atomic(participants, () => {
      if (fee) r.copper -= fee;
      participants.forEach((role, i) => {
        delete role.spouse;
        role.known = known[i];
        if (role.combat?.buffs?.[6003]) {
          const buffs = { ...role.combat.buffs }; delete buffs[6003];
          role.combat = { ...role.combat, buffs };
        }
      });
    }, fee ? r : undefined);
    clearFor(participants.map(role => role.id), 'Lời cầu hôn đã hủy.');
    if (participants.includes(peer?.role)) notify(peer, `Bạn và ${r.name} đã chính thức ly hôn.`);
    notify(ws, `Đã ly hôn với ${spouseName}.`);
    for (const self of [ws, ...(participants.includes(peer?.role) ? [peer] : [])]) {
      emit(self, 896, w => w.u8(0));
      refresh(self);
    }
    return { ok: true };
  }

  function onDisconnect(ws) {
    for (const proposal of proposals.values()) {
      if (proposal.from === ws || proposal.to === ws) remove(proposal, 'Đối phương đã ngắt kết nối, lời cầu hôn đã hủy.', ws);
    }
    const peer = ws.role?.spouse && find(ws.role.spouse.id);
    if (peer && peer !== ws) snapshot(peer, ws);
  }
  function login(ws) {
    snapshot(ws);
    const peer = ws.role?.spouse && find(ws.role.spouse.id);
    if (peer && peer !== ws) snapshot(peer);
  }
  function close() {
    closed = true;
    for (const proposal of proposals.values()) remove(proposal);
  }
  function isSpousePresent(role) {
    const peer = role?.spouse && find(role.spouse.id);
    return !!(peer && peer.role.spouse?.id === role.id && peer.role.scene === role.scene);
  }

  function handle(ws, packetId, payload) {
    // TODO: 882/884 shop and purchase; 891 whispers; 893 jade changes;
    // 897 couple flight. Wedding feasts (1160-1179) are outside Phase 5.1.
    if (!REQUEST_LENGTHS.has(packetId)) return false;
    if (!online(ws)) return true;
    if (!Buffer.isBuffer(payload) || payload.length !== REQUEST_LENGTHS.get(packetId)) {
      notify(ws, 'Độ dài packet hôn nhân không hợp lệ.'); return true;
    }
    try {
      let result;
      if (packetId === 880) {
        result = eligible(ws, payload.readInt32BE(0));
        if (result.ok) emit(ws, 881, w => writeIdentity(w, result.target.role));
      } else if (packetId === 885) {
        result = propose(ws, payload.readInt32BE(0), payload.readInt32BE(4));
      } else if (packetId === 887) {
        const fromId = payload.readInt32BE(0), jadeId = payload.readInt32BE(4), answer = payload[8];
        if (!validId(fromId) || !validJade(jadeId) || (answer !== 0 && answer !== 1)) {
          result = failure('Câu trả lời cầu hôn không hợp lệ.');
        } else result = answer === 1 ? accept(ws, fromId, jadeId) : cancel(ws, fromId, jadeId);
      } else if (packetId === 889) {
        info(ws); snapshot(ws);
      } else if (packetId === 895) {
        // Phase 5.1: mode 0 dissolves immediately, as requested; no mode-2 handshake.
        result = divorce(ws, payload[0]);
      }
      if (result?.msg) notify(ws, result.msg);
    } catch {
      notify(ws, 'Không thể xử lý hôn nhân, vui lòng thử lại.');
    }
    return true;
  }

  return { handle, propose, accept, cancel, divorce, isSpousePresent, onDisconnect, login, snapshot, sweep, close };
};
