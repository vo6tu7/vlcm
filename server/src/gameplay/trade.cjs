'use strict';

const { randomUUID, randomBytes, createHash } = require('node:crypto');
const createCoordinator = require('./trade-coordinator.cjs');
const { isAlive, READ_ONLY_PACKETS, canHandlePacket } = require('./alive.cjs');
const definitions = new Map(require('./inventory.cjs').itemDefinitions.map(item => [item.id, item]));
const STATES = Object.freeze({ inviting: 1, negotiating: 2, locked: 3, accepted: 4, committing: 5, completed: 6, cancelled: 7 });
const BASE_LENGTH = { 1: 4, 2: 5, 3: 0, 4: 4, 5: 4, 6: 9, 7: 4, 8: 4, 9: 0, 10: 0 };
const fingerprint = item => createHash('sha256').update(JSON.stringify(item)).digest('hex');
const token = () => randomBytes(16).toString('hex');

// C870 = action:u8 | legacy action fields | v1:u8 | tradeId:str | revision:u32 | token:str.
// All S871-877 keep their client layout, followed by the same v1 tail and state:u8.
function parse(body) {
  if (!Buffer.isBuffer(body) || body.length < 1 || body.length > 256) throw Error('Độ dài packet giao dịch không hợp lệ.');
  const action = body[0], size = BASE_LENGTH[action];
  if (size === undefined || body.length < 1 + size + 9) throw Error('Action hoặc độ dài packet giao dịch không hợp lệ.');
  let offset = 1 + size;
  const version = body[offset++];
  function string() {
    if (offset + 2 > body.length) throw Error('Thiếu dữ liệu giao dịch.');
    const length = body.readUInt16BE(offset); offset += 2;
    if (length > 64 || offset + length > body.length) throw Error('Chuỗi giao dịch không hợp lệ.');
    const value = body.toString('utf8', offset, offset + length); offset += length; return value;
  }
  const tradeId = string();
  if (offset + 4 > body.length) throw Error('Thiếu revision giao dịch.');
  const offerRevision = body.readUInt32BE(offset); offset += 4;
  const lockToken = string();
  if (version !== 1 || offset !== body.length) throw Error('Client cần hỗ trợ giao thức giao dịch v1.');
  return { action, payload: body.subarray(1, 1 + size), meta: { tradeId, offerRevision, lockToken } };
}

module.exports = function trade({ send, clients, save = () => {}, inventory,
  coordinator = createCoordinator({ inventory }), persist = async () => save(), settle = ws => inventory.snapshot(ws), now = Date.now } = {}) {
  const sessions = new Map(), byRole = new Map(), completed = new Map();
  let closed = false;
  function notice(ws, msg) { send(ws, 112, w => w.u8(1).str(msg)); }
  function failure(ws, msg) { notice(ws, msg); return { ok: false, msg }; }
  function getSession(ws) {
    const session = byRole.get(ws?.role?.id);
    if (!session) return null;
    const self = session.a.ws === ws && session.a.role === ws.role ? session.a
      : session.b.ws === ws && session.b.role === ws.role ? session.b : null;
    return self ? { session, self, other: self === session.a ? session.b : session.a } : null;
  }
  function online(side) { return clients.has(side.ws) && side.ws.ready && (side.ws.readyState === undefined || side.ws.readyState === 1) && side.ws.role === side.role; }
  function eligible(a, b) {
    return online(a) && online(b) && isAlive(a.role) && isAlive(b.role)
      && a.role.level >= 20 && b.role.level >= 20 && a.role.scene === b.role.scene
      && [a.role.x, a.role.y, b.role.x, b.role.y].every(Number.isFinite)
      && Math.max(Math.abs(a.role.x - b.role.x), Math.abs(a.role.y - b.role.y)) <= 6;
  }
  function emit(session, side, id, write) {
    if (side.ws.readyState !== undefined && side.ws.readyState !== 1) return;
    send(side.ws, id, w => {
      write(w, side);
      w.u8(1).str(session.tradeId).u32(session.offerRevision).str(side.lockToken).u8(STATES[session.state]);
    });
  }
  function both(session, id, write) { for (const side of [session.a, session.b]) emit(session, side, id, write); }
  function locks(session) {
    for (const owner of [session.a, session.b]) both(session, 876, w => w.i32(owner.role.id).u8(owner.lockedRevision === session.offerRevision ? 1 : 0));
  }
  function contents(session) {
    for (const owner of [session.a, session.b]) {
      both(session, 873, w => {
        w.i32(owner.role.id).u8(owner.items.length);
        for (const offer of owner.items) {
          inventory.writeItem(w, { slot: offer.slot, id: offer.itemId, count: offer.count, bind: false });
        }
        w.u16(0); // Couple metadata tail consumed by the original ItemStore parser.
      });
      both(session, 874, w => w.i32(owner.role.id).f64(owner.copper).i32(0));
    }
    locks(session);
  }
  function release(session) {
    sessions.delete(session.tradeId);
    for (const side of [session.a, session.b]) if (byRole.get(side.role.id) === session) byRole.delete(side.role.id);
    const jobs = session.jobs.splice(0);
    for (const job of jobs) { try { job(); } catch (error) { console.error('deferred trade reward', error.message); } }
  }
  function cancelSession(session, msg = 'Đã hủy giao dịch.') {
    if (session.state === 'committing') return false;
    session.state = 'cancelled';
    both(session, 877, w => w.u8(0).str(msg));
    release(session); return true;
  }
  function refresh(session) {
    session.offerRevision++;
    for (const side of [session.a, session.b]) {
      side.lockedRevision = null; side.confirmedRevision = null; side.lockToken = token();
    }
    session.lastActivity = now();
  }
  function request(ws, targetId) {
    sweep();
    if (closed || !ws?.role || targetId === ws.role.id) return failure(ws, 'Không thể tự giao dịch hoặc server đang đóng.');
    const target = [...clients].find(peer => peer.role?.id === targetId && peer !== ws && peer.ready);
    const a = { ws, role: ws.role, items: [], copper: 0, lockedRevision: null, confirmedRevision: null, lockToken: token() };
    const b = { ws: target, role: target?.role, items: [], copper: 0, lockedRevision: null, confirmedRevision: null, lockToken: token() };
    if (!target || !eligible(a, b)) return failure(ws, 'Hai bên phải online, còn sống, cấp 20 và ở trong phạm vi 6 ô.');
    if (byRole.has(a.role.id) || byRole.has(b.role.id)) return failure(ws, 'Một người đang có lời mời hoặc phiên giao dịch.');
    const session = { tradeId: randomUUID(), offerRevision: 0, state: 'inviting', a, b, createdAt: now(), lastActivity: now(), jobs: [] };
    sessions.set(session.tradeId, session);
    for (const side of [a, b].sort((x, y) => x.role.id - y.role.id)) byRole.set(side.role.id, session);
    both(session, 871, w => w.i32(a.role.id).str(a.role.name || ''));
    return { ok: true, session };
  }
  function accept(ws, inviterId, accepted = true) {
    const ctx = getSession(ws);
    if (!ctx || ctx.session.state !== 'inviting' || ctx.self !== ctx.session.b || ctx.other.role.id !== inviterId) return failure(ws, 'Lời mời không hợp lệ hoặc đã hết hạn.');
    const { session } = ctx;
    if (now() - session.createdAt >= 60000) { cancelSession(session, 'Lời mời giao dịch đã hết hạn.'); return { ok: false }; }
    if (!accepted) { cancelSession(session, 'Đã từ chối giao dịch.'); return { ok: true }; }
    if (!eligible(session.a, session.b)) { cancelSession(session, 'Đối phương không còn đủ điều kiện giao dịch.'); return { ok: false }; }
    session.state = 'negotiating'; session.startedAt = session.lastActivity = now();
    both(session, 872, (w, side) => { const peer = side === session.a ? session.b : session.a; w.i32(peer.role.id).str(peer.role.name || '').u16(peer.role.level); });
    for (const owner of [session.a, session.b]) both(session, 875, w => w.i32(owner.role.id).i32(-1).i32(0));
    contents(session);
    return { ok: true, session };
  }
  function editable(ws) {
    const ctx = getSession(ws);
    if (!ctx || ctx.session.state !== 'negotiating' || ctx.self.lockedRevision !== null) {
      failure(ws, 'Giao dịch đã khóa hoặc chưa bắt đầu; hãy hủy để sửa.'); return null;
    }
    return ctx;
  }
  function reservation(role, value) {
    if (!value || !Number.isInteger(value.slot) || value.slot < 100 || value.slot >= 100 + (role.inventory?.pages || 0) * 30
      || !Number.isSafeInteger(value.count) || value.count < 1) throw Error('Ô đồ hoặc số lượng giao dịch không hợp lệ.');
    const item = role.inventory.slots.find(item => item.slot === value.slot);
    const def = definitions.get(item?.id);
    if (!item || item.count < value.count) throw Error('Không đủ vật phẩm trong ô đã chọn.');
    if (item.bind !== false) throw Error('Không thể giao dịch vật phẩm đã khóa.');
    if (!def || def.kind === 2 || value.count > (def.stack || 99)
      || Object.keys(item).some(key => !['id', 'slot', 'count', 'bind'].includes(key))) throw Error('Vật phẩm đặc biệt này chưa hỗ trợ giao dịch.');
    return { ownerId: role.id, slot: item.slot, id: item.id, itemId: item.id, count: value.count, fingerprint: fingerprint(item) };
  }
  function validOffers(session) {
    for (const side of [session.a, session.b]) {
      if (!Number.isSafeInteger(side.role.copper ?? 0) || (side.role.copper ?? 0) < side.copper) throw Error('Không đủ tiền đồng để giao dịch.');
      for (const item of side.items) {
        const current = reservation(side.role, item);
        if (current.itemId !== item.itemId || current.fingerprint !== item.fingerprint || current.ownerId !== item.ownerId) throw Error('Vật phẩm đã thay đổi; hãy bỏ đồ ra rồi thêm lại.');
      }
    }
  }
  function offer(ws, { copper = 0, items = [] }) {
    const ctx = editable(ws); if (!ctx) return { ok: false };
    try {
      if (!Number.isSafeInteger(copper) || copper < 0 || copper > 0x7fffffff || copper > (ctx.self.role.copper ?? 0)) throw Error('Số đồng không hợp lệ hoặc không đủ tiền.');
      if (!Array.isArray(items) || items.length > 5 || new Set(items.map(item => item.slot)).size !== items.length) throw Error('Tối đa 5 ô vật phẩm và không được lặp ô.');
      const reservations = items.map(item => {
        const resolved = reservation(ctx.self.role, item);
        if (item.fingerprint && item.fingerprint !== resolved.fingerprint) throw Error('Vật phẩm đã thay đổi; hãy bỏ đồ ra rồi thêm lại.');
        return resolved;
      });
      ctx.self.items = reservations; ctx.self.copper = copper;
      refresh(ctx.session); contents(ctx.session); return { ok: true };
    } catch (error) { return failure(ws, error.message); }
  }
  function lock(ws) {
    const ctx = getSession(ws);
    if (!ctx || !['negotiating', 'locked'].includes(ctx.session.state)) return failure(ws, 'Chưa thể khóa giao dịch.');
    try { validOffers(ctx.session); } catch (error) { return failure(ws, error.message); }
    ctx.self.lockedRevision = ctx.session.offerRevision;
    if (ctx.other.lockedRevision === ctx.session.offerRevision) ctx.session.state = 'locked';
    ctx.session.lastActivity = now(); locks(ctx.session); return { ok: true };
  }
  function success(session, side) {
    emit(session, side, 877, w => {
      const received = side === session.a ? session.b : session.a;
      w.u8(1).f64(received.copper).i32(0).str('').u8(received.items.length);
      for (const item of received.items) w.i32(item.id).i32(item.count);
    });
  }
  function snapshots(session) {
    for (const side of [session.a, session.b]) if (online(side)) {
      try { settle(side.ws); } catch (error) { console.error('trade snapshot', error.message); }
    }
  }
  function reset(session, error) {
    session.state = 'negotiating'; refresh(session);
    const msg = error.code === 'TRANSACTION_ABORTED' ? 'Túi đồ đã đầy hoặc vật phẩm không còn đủ.' : error.message || 'Giao dịch thất bại.';
    both(session, 877, w => w.u8(0).str(msg)); contents(session);
    if (session.disconnected) cancelSession(session, 'Đối phương đã ngắt kết nối.');
    return { ok: false, completed: false, msg };
  }
  async function commit(session) {
    if (!session.receipt) {
      try {
        await persist(); // Original assets must be durable before publication.
        validOffers(session);
        const receipt = await coordinator.executeSwap(session.a.role, session.a.items, session.a.copper, session.b.role, session.b.items, session.b.copper);
        session.receipt = { ...receipt, swapId: receipt.tradeId, tradeId: session.tradeId, offerRevision: session.offerRevision };
        for (const side of [session.a, session.b]) {
          side.role.tradeReceipts ??= {};
          side.role.tradeReceipts[session.tradeId] = structuredClone(session.receipt);
        }
        save();
      } catch (error) {
        if (!session.receipt) return reset(session, error);
        // Publication succeeded: never swap or rollback again, even if saving failed.
      }
    }
    try { await persist(); }
    catch (error) {
      session.persistenceError = true;
      for (const side of [session.a, session.b]) if (online(side)) notice(side.ws, 'Đang chờ lưu giao dịch; tài sản vẫn khóa, không xác nhận lại.');
      return { ok: false, pending: true, completed: false };
    }
    session.persistenceError = false; session.state = 'completed'; session.finishedAt = now();
    completed.set(session.tradeId, session);
    for (const side of [session.a, session.b]) success(session, side);
    snapshots(session); release(session);
    return { ok: true, completed: true, receipt: session.receipt };
  }
  function runCommit(session) {
    if (!session.commitPromise) {
      session.commitPromise = commit(session).finally(() => { session.commitPromise = null; });
    }
    return session.commitPromise;
  }
  async function confirm(ws) {
    const ctx = getSession(ws);
    if (!ctx) return failure(ws, 'Không trong phiên giao dịch.');
    const { session, self } = ctx;
    if (session.state === 'committing') { locks(session); return session.commitPromise || runCommit(session); }
    if (!['locked', 'accepted'].includes(session.state)
      || session.a.lockedRevision !== session.offerRevision || session.b.lockedRevision !== session.offerRevision) return failure(ws, 'Cả hai phải khóa cùng phiên bản trước khi xác nhận.');
    if (!eligible(session.a, session.b)) return failure(ws, 'Đối phương không còn đủ điều kiện giao dịch.');
    try { validOffers(session); } catch (error) { return reset(session, error); }
    self.confirmedRevision = session.offerRevision; session.lastActivity = now();
    if (session.a.confirmedRevision !== session.offerRevision || session.b.confirmedRevision !== session.offerRevision) {
      session.state = 'accepted'; locks(session); return { ok: true, completed: false };
    }
    session.state = 'committing'; locks(session);
    return runCommit(session);
  }
  function cancel(ws) { const ctx = getSession(ws); return ctx ? cancelSession(ctx.session) : false; }
  function isRoleLocked(id) { const session = byRole.get(id); return !!session && session.state !== 'inviting'; }
  function isLocked(ws) { return isRoleLocked(ws?.role?.id); }
  function guard(ws, id, body) {
    if (!isLocked(ws) || id === 870 || READ_ONLY_PACKETS.has(id)
      || ([1345, 2520].includes(id) && canHandlePacket({ combat: { hp: 0 } }, id, body))) return false;
    notice(ws, 'Túi đồ và tiền đang khóa trong giao dịch; hãy hủy trước khi thao tác.'); return true;
  }
  function defer(ws, job) { const ctx = getSession(ws); if (!ctx || !isLocked(ws)) return false; ctx.session.jobs.push(job); return true; }
  function onDisconnect(ws) {
    const ctx = getSession(ws); if (!ctx) return;
    if (ctx.session.state === 'committing') { ctx.session.disconnected = true; return; }
    cancelSession(ctx.session, 'Đối phương đã ngắt kết nối, giao dịch đã hủy.');
  }
  function sweep() {
    for (const session of sessions.values()) {
      if (session.state === 'committing') {
        if (session.persistenceError && !session.commitPromise) runCommit(session).catch(error => console.error('trade persistence', error.message));
        continue;
      }
      if (session.state === 'inviting' ? now() - session.createdAt >= 60000
        : now() - session.lastActivity >= 120000 || now() - session.startedAt >= 300000) cancelSession(session, 'Giao dịch đã hết thời gian chờ.');
    }
    for (const [id, session] of completed) if (now() - session.finishedAt >= 300000) completed.delete(id);
  }
  function authenticate(ws, meta) {
    const ctx = getSession(ws), session = ctx?.session || completed.get(meta.tradeId);
    const self = ctx?.self || (session?.a.ws === ws ? session.a : session?.b.ws === ws ? session.b : null);
    if (!session || !self || self.role !== ws.role || session.tradeId !== meta.tradeId
      || session.offerRevision !== meta.offerRevision || self.lockToken !== meta.lockToken) throw Error('Phiên, revision hoặc token giao dịch đã cũ/không hợp lệ.');
    return { session, self, other: self === session.a ? session.b : session.a };
  }
  function dispatch(ws, action, payload, meta) {
    sweep();
    if (action === 1) {
      if (meta.tradeId || meta.offerRevision || meta.lockToken) return failure(ws, 'Request phải tạo phiên giao dịch mới.');
      return request(ws, payload.readInt32BE(0));
    }
    const ctx = authenticate(ws, meta), { session, self } = ctx;
    if (session.state === 'completed') {
      if (action !== 10) return failure(ws, 'Giao dịch đã kết thúc.');
      success(session, self); snapshots(session); return { ok: true, receipt: session.receipt };
    }
    if (action === 2) {
      if (payload[0] !== 0 && payload[0] !== 1) return failure(ws, 'Answer phải là 0 hoặc 1.');
      return accept(ws, payload.readInt32BE(1), payload[0] === 1);
    }
    if (action === 3) { if (!cancel(ws)) return failure(ws, 'Giao dịch đang lưu, chưa thể hủy.'); return { ok: true }; }
    if (action === 7 || action === 8) return failure(ws, 'Giao dịch thú cưỡi chưa được hỗ trợ.');
    if (action === 9) return lock(ws);
    if (action === 10) return confirm(ws);
    if (!editable(ws)) return { ok: false };
    if (action === 4) {
      const slot = payload.readInt16BE(0), requested = payload.readInt16BE(2);
      const count = requested === 0 ? self.role.inventory.slots.find(item => item.slot === slot)?.count : requested;
      return offer(ws, { copper: self.copper, items: [...self.items, { slot, count }] });
    }
    if (action === 5) {
      const slot = payload.readInt16BE(0);
      if (payload.readInt16BE(2) !== slot || !self.items.some(item => item.slot === slot)) return failure(ws, 'Không có vật phẩm trong ô giao dịch cần bỏ.');
      return offer(ws, { copper: self.copper, items: self.items.filter(item => item.slot !== slot) });
    }
    const currency = payload[0], amount = payload.readDoubleBE(1);
    if (currency !== 1) return currency === 2 && amount === 0 ? { ok: true } : failure(ws, 'Chỉ hỗ trợ giao dịch tiền đồng, chưa hỗ trợ vàng.');
    return offer(ws, { copper: amount, items: self.items });
  }
  // Router form: handle(ws, 870, body). Direct form: handle(ws, body).
  // For an already stripped payload use handleAction(ws, action, payloadWithV1Tail).
  function handle(ws, id, body) {
    if (Buffer.isBuffer(id)) { body = id; id = 870; }
    if (id !== 870) return false;
    try {
      const { action, payload, meta } = parse(body);
      const result = dispatch(ws, action, payload, meta);
      if (result && typeof result.then === 'function') return result.then(() => true, error => { failure(ws, error.message); return true; });
    } catch (error) { failure(ws, error.message); }
    return true;
  }
  const timer = setInterval(sweep, 1000); timer.unref();
  function close() { closed = true; clearInterval(timer); for (const session of sessions.values()) cancelSession(session, 'Server đang đóng.'); }
  return { handle, handleAction: (ws, action, payload) => handle(ws, Buffer.concat([Buffer.from([action]), payload])),
    request, accept, offer, lock, confirm, cancel, getSession, guard, isLocked, isRoleLocked, defer, onDisconnect, sweep, close };
};

module.exports.parse = parse;
module.exports.STATES = STATES;
