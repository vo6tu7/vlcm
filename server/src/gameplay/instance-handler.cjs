'use strict';

const { randomInt } = require('node:crypto');
const { isAlive } = require('./alive.cjs');
const definitions = new Map(require('./inventory.cjs').itemDefinitions.map(item => [item.id, item]));
const SIZES = { 650: 4, 651: 10, 652: 5, 654: 4, 655: 4, 657: 1 };
const distance = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

module.exports = function ({ send, clients, save, transfer, inventory, scenes, team, revive,
  onRevive = () => {}, manager, now, timeLimitMs }) {
  const invitations = new Map(), byRole = new Map(), prompts = new WeakMap();
  const online = ws => !!ws?.role && clients.has(ws) && ws.ready
    && (ws.readyState === undefined || ws.readyState === 1);
  function fail(ws, msg) { send(ws, 674, w => w.str(msg)); return { ok: false, msg }; }
  function nearNpc(ws, id) {
    if (id !== 1656) return false;
    if (!scenes.size) return true; // Injectable core fixtures need no map assets.
    const npc = scenes.get(ws.role.scene)?.npcs?.find(npc => npc.id === id);
    return !!npc && distance(ws.role, npc) <= 8;
  }
  function eligible(ws, inst) {
    return online(ws) && isAlive(ws.role) && ws.role.level >= inst.levelLow
      && !ws.role.activeInstance && !ws.role.instanceReturn
      && (manager.list(ws).find(row => row.id === inst.id)?.available === true);
  }
  function list(ws, npcId) {
    if (!online(ws) || !nearNpc(ws, npcId)) return fail(ws, 'Hãy đến gần NPC Truyền Tống để xem phó bản.');
    const rows = manager.list(ws);
    send(ws, 670, w => {
      w.i32(npcId).u8(rows.length);
      for (const row of rows) {
        const def = manager.definitions[row.id], item = definitions.get(def.itemReward);
        w.i32(row.id).i32(row.sceneId).str(row.name).str('').u32(0xffffff)
          .u16(row.levelLow).u16(0).u8(row.id === 13 ? 1 : 0).u8(1)
          .u16(row.entered).u16(row.limit).u8(0).u8(2 | (row.available && isAlive(ws.role) ? 1 : 0))
          .str('').str(`Yêu cầu cấp ${row.levelLow}. Thời gian tối đa ${timeLimitMs / 60000} phút.`)
          .u8(item ? 1 : 0);
        if (item) w.i32(item.id).i32(1).str(item.name);
      }
      // Omit the optional difficulty extension: client defaults to level 0/Sơ/100%.
    });
    return { ok: true };
  }
  function snapshot(ws) {
    const run = ws.role?.activeInstance, def = manager.definitions[run?.id];
    send(ws, 675, w => {
      w.i32(def ? def.id : 0);
      if (def) w.str(def.name).i32(Math.min(timeLimitMs, Math.max(0, now() - run.startedAt)))
        .i32(timeLimitMs).u8(0).u16(1).u16(1).i32(0).i32(0)
        .str('Hoàn thành mục tiêu phó bản.').str('Cổng thoát đưa về đúng vị trí trước khi vào.');
    });
    if (def || ws.role?.instanceReturn) {
      const ports = scenes.get(ws.role.scene)?.trans || [];
      send(ws, 678, w => {
        w.i32(ws.role.scene).u8(Math.min(ports.length, 255));
        for (const port of ports.slice(0, 255)) w.i32(port.id).i16(port.x).i16(port.y).str(port.targetName || 'Thoát phó bản').u8(1);
      });
    }
  }
  function clear(invite, reason) {
    invitations.delete(invite.id);
    for (const member of invite.members) {
      if (byRole.get(member.role.id) === invite) byRole.delete(member.role.id);
      if (reason && online(member)) fail(member, reason);
    }
  }
  function validateMembers(invite) {
    const current = team(invite.leader), ids = current?.members || [invite.leader.role.id];
    if ((current?.leader ?? invite.leader.role.id) !== invite.leader.role.id
      || ids.length !== invite.members.length || !invite.members.every(ws => ids.includes(ws.role.id))) return false;
    return invite.members.every(ws => eligible(ws, invite.inst) && nearNpc(ws, invite.npcId));
  }
  function start(invite) {
    if (!validateMembers(invite)) { clear(invite, 'Đội hoặc điều kiện vào phó bản đã thay đổi.'); return; }
    // Keep entry atomic for team members if any transfer is refused.
    const before = invite.members.map(ws => ({ ws, state: structuredClone({
      instances: ws.role.instances, activeInstance: ws.role.activeInstance,
      scene: ws.role.scene, x: ws.role.x, y: ws.role.y,
    }) }));
    const moved = [];
    clear(invite);
    for (const member of invite.members) send(member, 673, w => w.i32(invite.id).u8(1));
    for (const ws of invite.members) {
      const result = manager.enter(ws, invite.inst.id);
      if (!result.ok) {
        for (const record of before) {
          const { role } = record.ws, { state } = record;
          role.instances = state.instances;
          if (state.activeInstance === undefined) delete role.activeInstance;
          else role.activeInstance = state.activeInstance;
          if (moved.includes(record.ws)) {
            // Reuse origin recovery if a return transfer itself is temporarily blocked.
            role.instanceReturn = { scene: state.scene, x: state.x, y: state.y };
            manager.leave(record.ws);
          }
          fail(record.ws, result.msg || 'Không thể đưa cả đội vào phó bản.');
        }
        save(); return;
      }
      moved.push(ws);
    }
  }
  function enter(ws, npcId, mapId, mode, difficulty) {
    if (!online(ws) || !nearNpc(ws, npcId)) return fail(ws, 'Hãy đến gần NPC Truyền Tống để vào phó bản.');
    const inst = Object.values(manager.definitions).find(def => def.sceneId === mapId);
    if (!inst) return fail(ws, 'Phó bản không tồn tại.');
    if (mode !== 1 || difficulty !== 0) return fail(ws, 'Hiện chỉ hỗ trợ chế độ thường, độ khó Sơ.');
    if (!eligible(ws, inst)) return fail(ws, 'Chưa đủ cấp, đã hết lượt hoặc đang có phiên phó bản.');
    const own = team(ws), ids = own?.members || [ws.role.id];
    if ((own?.leader ?? ws.role.id) !== ws.role.id) return fail(ws, 'Chỉ đội trưởng được mở phó bản.');
    if (inst.id === 13 && ids.length > 1) return fail(ws, 'Tàng Kinh Các chỉ cho phép vào một mình.');
    if (ids.length > 7) return fail(ws, 'Đội phó bản tối đa 7 người.');
    const members = ids.map(id => [...clients].find(peer => peer.role?.id === id && peer.ready));
    if (members.some(member => !member || !eligible(member, inst) || !nearNpc(member, npcId))) return fail(ws, 'Có thành viên chưa đủ điều kiện hoặc không ở gần NPC.');
    if (members.some(member => byRole.has(member.role.id))) return fail(ws, 'Thành viên đang có lời mời phó bản khác.');
    if (members.length === 1) {
      const result = manager.enter(ws, inst.id);
      if (!result.ok) fail(ws, result.msg);
      return result;
    }
    let id; do { id = randomInt(1, 0x7fffffff); } while (invitations.has(id));
    const invite = { id, inst, npcId, leader: ws, members, accepted: new Set([ws.role.id]), until: now() + 30000 };
    invitations.set(id, invite);
    for (const member of members) byRole.set(member.role.id, invite);
    for (const member of members) send(member, 671, w => {
      w.i32(id).str(inst.name).u16(inst.levelLow).u8(1).u8(30).i32(ws.role.id)
        .u8(ws.role.head || 0).str('').u16(inst.enterCountLimit).u8(members.length);
      for (const peer of members) w.i32(peer.role.id).str(peer.role.name || '').u16(peer.role.level)
        .u8(peer.role.party || 0).u8(peer === ws ? 1 : 3);
    });
    return { ok: true };
  }
  function reply(ws, id, answer) {
    const invite = byRole.get(ws.role.id);
    if (!invite || invite.id !== id || !invite.members.includes(ws) || invite.until <= now()) return fail(ws, 'Lời mời phó bản không còn hợp lệ.');
    if (answer !== 1 && answer !== 2) return fail(ws, 'Reply phải là 1 (đồng ý) hoặc 2 (từ chối).');
    if (answer === 2) { clear(invite, 'Thành viên đã từ chối, hủy vào phó bản.'); return; }
    invite.accepted.add(ws.role.id);
    for (const peer of invite.members) send(peer, 672, w => w.i32(ws.role.id).u8(1));
    if (invite.accepted.size === invite.members.length) start(invite);
  }
  function portal(ws, x, y, confirm) {
    const r = ws.role;
    if (!online(ws) || !isAlive(r) || (!r.activeInstance && !r.instanceReturn)) return fail(ws, 'Hiện không thể sử dụng cổng phó bản.');
    const port = scenes.get(r.scene)?.trans?.find(port => port.x === x && port.y === y);
    if (!port || distance(r, port) > 1) return fail(ws, 'Cổng phó bản không hợp lệ hoặc ở quá xa.');
    if (!confirm) {
      prompts.set(ws, { x, y, scene: r.scene, target: port.target, until: now() + 30000 });
      send(ws, 679, w => w.i16(x).i16(y).str('Bạn muốn sử dụng cổng phó bản?')); return;
    }
    const pending = prompts.get(ws); prompts.delete(ws);
    if (!pending || pending.scene !== r.scene || pending.x !== x || pending.y !== y || pending.target !== port.target || pending.until <= now()) return fail(ws, 'Xác nhận cổng đã cũ hoặc không hợp lệ.');
    if (!r.activeInstance || port.target === r.activeInstance.returnTo.scene || port.target === 20002) {
      const result = manager.leave(ws); if (!result.ok) fail(ws, result.msg);
    } else {
      try {
        if (transfer(ws, port.target) !== true) throw Error('transfer failed');
        save(); snapshot(ws);
      } catch { fail(ws, 'Chưa thể đi qua cổng phó bản.'); }
    }
  }
  function death(ws) {
    // The shipped S680/C657 dialog is registered globally, including world scenes.
    if (online(ws) && !isAlive(ws.role)) send(ws, 680, w => w.u8(30).u8(0));
  }
  function resurrect(ws, mode) {
    const r = ws.role;
    if (!online(ws) || isAlive(r)) return fail(ws, 'Hiện không cần hồi sinh.');
    const reject = msg => { death(ws); return fail(ws, msg); };
    if (mode !== 1 && mode !== 2) return fail(ws, 'Chế độ hồi sinh không hợp lệ.');
    let rose;
    if (mode === 2) {
      try {
        if (r.activeInstance || r.instanceReturn) {
          const result = manager.leave(ws); if (!result.ok) return reject(result.msg);
        } else if (typeof transfer !== 'function' || transfer(ws, 20002) !== true) {
          return reject('Chưa thể về thành hồi sinh; hãy thử lại.');
        }
      } catch {
        return reject('Chưa thể về thành hồi sinh; hãy thử lại.');
      }
    } else {
      if (r.activeInstance?.id === 13) return reject('Không thể hồi sinh tại chỗ trong Tàng Kinh Các.');
      // Client counts roses 1201..1206 for this action; consume one server-owned stack.
      rose = r.inventory?.slots.find(item => item.slot >= 100 && item.id >= 1201 && item.id <= 1206 && item.count > 0);
      if (!rose) return reject('Cần một Hoa Hồng để hồi sinh tại chỗ.');
    }
    const combat = r.combat, before = structuredClone(combat);
    const apply = () => { if (revive(ws) !== true) throw Error('revive failed'); };
    try {
      if (rose) inventory.transaction(r, tx => { tx.consume(rose.slot, 1); apply(); });
      else { apply(); save(); }
    } catch {
      r.combat = combat;
      for (const key of Object.keys(combat)) if (!Object.hasOwn(before, key)) delete combat[key];
      Object.assign(combat, before);
      death(ws);
      return fail(ws, 'Không thể hồi sinh lúc này; vật phẩm được giữ nguyên.');
    }
    if (rose) inventory.snapshot(ws);
    onRevive(ws);
    send(ws, 681, w => w.u8(1));
  }
  function tick(ws) {
    const invite = byRole.get(ws.role?.id);
    if (invite && invite.until <= now()) clear(invite, 'Lời mời phó bản đã hết hạn.');
    if (ws.role?.instanceReturn && online(ws) && (ws.instanceExitRetryAt || 0) <= now()) {
      ws.instanceExitRetryAt = now() + 1000;
      manager.leave(ws);
    }
    const run = ws.role?.activeInstance;
    if (run && online(ws) && now() - run.startedAt >= timeLimitMs) {
      if ((ws.instanceExitRetryAt || 0) > now()) return;
      ws.instanceExitRetryAt = now() + 1000;
      const result = manager.leave(ws);
      if (!result.ok) fail(ws, result.msg);
      else fail(ws, 'Phó bản đã hết thời gian, bạn được đưa về vị trí cũ.');
    }
  }
  function onDisconnect(ws) {
    prompts.delete(ws);
    const invite = byRole.get(ws.role?.id);
    if (invite?.members.includes(ws)) clear(invite, 'Thành viên đã ngắt kết nối, hủy lời mời phó bản.');
  }
  function handle(ws, id, payload) {
    // TODO: decode Reward/Leave/MazeExp payloads before enabling these requests.
    if ([653, 656, 658].includes(id) || SIZES[id] === undefined) return false;
    if (!Buffer.isBuffer(payload) || payload.length !== SIZES[id]) { fail(ws, 'Độ dài packet phó bản không hợp lệ.'); return true; }
    if (!ws?.role) return true;
    try {
      tick(ws);
      if (id === 650) list(ws, payload.readInt32BE(0));
      else if (id === 651) enter(ws, payload.readInt32BE(0), payload.readInt32BE(4), payload[8], payload[9]);
      else if (id === 652) reply(ws, payload.readInt32BE(0), payload[4]);
      else if (id === 654 || id === 655) portal(ws, payload.readInt16BE(0), payload.readInt16BE(2), id === 655);
      else resurrect(ws, payload[0]);
    } catch (error) { fail(ws, error.message || 'Không thể xử lý phó bản lúc này.'); }
    return true;
  }
  return { handle, snapshot, tick, death, onDisconnect };
};
