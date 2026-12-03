const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const createTrade = require('../src/gameplay/trade.cjs');
const createInventory = require('../src/gameplay/inventory.cjs');
const createCoordinator = require('../src/gameplay/trade-coordinator.cjs');
const { Writer, frames } = require('../src/network/codec.cjs');

const EMPTY = { tradeId: '', revision: 0, lockToken: '' };
const activeTrades = new Set();
afterEach(() => { for (const trade of activeTrades) trade.close(); activeTrades.clear(); });
const item = (bind = false, count = 1, slot = 100) => ({ slot, id: 30101, count, bind });
const fullBag = () => Array.from({ length: 30 }, (_, index) => ({ slot: 100 + index, id: 2001, count: 1 }));
const body = callback => { const writer = new Writer(); callback?.(writer); return writer.bytes(); };
function frame(id, bytes) {
  const buffer = Buffer.alloc(bytes.length + 6);
  buffer.writeUInt16BE(buffer.length); buffer.writeInt32BE(id, 2); bytes.copy(buffer, 6);
  return buffer;
}
function command(action, write, metadata = EMPTY) {
  return body(w => {
    w.u8(action); write?.(w);
    w.u8(1).str(metadata.tradeId).u32(metadata.revision).str(metadata.lockToken);
  });
}
class Reader {
  constructor(bytes) { this.bytes = bytes; this.offset = 0; }
  get left() { return this.bytes.length - this.offset; }
  number(method, size) {
    assert.ok(this.left >= size, 'packet must contain the declared field');
    const value = this.bytes[method](this.offset); this.offset += size; return value;
  }
  u8() { return this.number('readUInt8', 1); }
  i16() { return this.number('readInt16BE', 2); }
  u16() { return this.number('readUInt16BE', 2); }
  i32() { return this.number('readInt32BE', 4); }
  u32() { return this.number('readUInt32BE', 4); }
  f64() { return this.number('readDoubleBE', 8); }
  str() {
    const size = this.u16(); assert.ok(this.left >= size);
    const value = this.bytes.toString('utf8', this.offset, this.offset + size); this.offset += size; return value;
  }
}
function readItem(r) {
  const value = { slot: r.i16(), id: r.i32(), count: r.i32(), quality: r.u8(), bind: (r.u8() & 1) !== 0,
    dur: r.i32(), innate: r.u8(), stars: [], opts: [], gems: [] };
  for (let n = r.u8(); n > 0; n--) value.stars.push(r.u8());
  for (let n = r.u8(); n > 0; n--) value.opts.push({ type: r.u8(), val: r.i32() });
  value.durMax = r.i32();
  for (let n = r.u8(); n > 0; n--) value.gems.push({ id: r.i32(), type: r.u8(), val: r.i32() });
  value.cvType = r.u8(); value.cvVal = r.u8(); value.ascend = r.u8();
  return value;
}
function parse(packet) {
  assert.ok(packet, 'expected response packet');
  const r = new Reader(packet.b), value = { id: packet.id };
  if (packet.id === 871) { value.role = r.i32(); value.name = r.str(); }
  else if (packet.id === 872) { value.role = r.i32(); value.name = r.str(); value.level = r.u16(); }
  else if (packet.id === 873) {
    value.role = r.i32(); value.items = [];
    for (let n = r.u8(); n > 0; n--) value.items.push(readItem(r));
    // Keep the legacy optional couple tail before the versioned trade tail.
    for (let n = r.u16(); n > 0; n--) { r.i16(); r.str(); r.str(); r.f64(); }
  } else if (packet.id === 874) { value.role = r.i32(); value.copper = r.f64(); value.gold = r.i32(); }
  else if (packet.id === 875) {
    value.role = r.i32(); value.horseId = r.i32(); value.mountId = r.i32();
    if (value.horseId !== -1) { value.name = r.str(); value.quality = r.u8(); value.grade = r.u16(); value.icon = r.i32(); }
  } else if (packet.id === 876) { value.role = r.i32(); value.locked = r.u8() !== 0; }
  else if (packet.id === 877) {
    value.ok = r.u8() === 1;
    if (value.ok) {
      value.copper = r.f64(); value.gold = r.i32(); value.mount = r.str(); value.items = [];
      for (let n = r.u8(); n > 0; n--) value.items.push({ id: r.i32(), count: r.i32() });
    } else value.msg = r.str();
  } else assert.fail('unexpected trade packet ' + packet.id);
  value.version = r.u8(); value.tradeId = r.str(); value.revision = r.u32(); value.lockToken = r.str(); value.state = r.u8();
  assert.equal(value.version, 1); assert.equal(r.left, 0, 'legacy payload and v1 tail consume the entire frame');
  return value;
}
let nextRoleId = 910000;
function harness(options = {}) {
  let time = 1000000;
  const role = (name, slots, copper) => ({ id: ++nextRoleId, name, level: 30, scene: 20001, x: 20, y: 20,
    copper, wallet: { gold: 50, locked: 10 }, combat: { hp: 1000, mp: 500, buffs: {}, cooldowns: {} },
    inventory: { pages: 1, cooldown: 0, originalCatalogVersion: 1, slots: structuredClone(slots) } });
  const a = { ready: true, role: role('Người bán', options.slotsA ?? [item()], 0) };
  const b = { ready: true, role: role('Người mua', options.slotsB ?? [], 100) };
  const clients = new Set([a, b]), packets = [], saves = [];
  const send = (ws, id, callback) => {
    const raw = frame(id, body(callback)), decoded = frames(raw);
    assert.equal(raw.readUInt16BE(), raw.length); assert.equal(decoded.length, 1);
    packets.push({ ws, id: decoded[0].id, b: decoded[0].body, raw });
  };
  const save = () => saves.push(structuredClone([a.role, b.role]));
  const inventory = createInventory({ send, save });
  const coordinator = options.coordinator ?? createCoordinator({ inventory });
  const trade = createTrade({ send, clients, save, inventory, coordinator, now: () => time,
    ...(options.persist ? { persist: options.persist } : {}) });
  activeTrades.add(trade);
  const metadata = ws => {
    const ctx = trade.getSession(ws);
    return ctx ? { tradeId: ctx.session.tradeId, revision: ctx.session.offerRevision, lockToken: ctx.self.lockToken } : EMPTY;
  };
  const call = (ws, action, write, meta = metadata(ws)) => trade.handle(ws, 870, command(action, write, meta));
  const last = (ws, id) => packets.findLast(packet => packet.ws === ws && packet.id === id);
  const open = async () => {
    await call(a, 1, w => w.i32(b.role.id), EMPTY);
    const invitation = parse(last(b, 871));
    await call(b, 2, w => w.u8(1).i32(a.role.id), invitation);
    assert.ok(trade.getSession(a)); assert.ok(trade.getSession(b));
    return invitation;
  };
  const prepare = async () => {
    await open();
    await call(a, 4, w => w.i16(100).i16(0));
    await call(b, 6, w => w.u8(1).f64(100));
    await call(a, 9); await call(b, 9);
  };
  return { a, b, trade, inventory, coordinator, clients, packets, saves, metadata, call, last, open, prepare,
    advance: elapsed => { time += elapsed; },
    unchanged: () => { const before = structuredClone([a.role, b.role]); return () => assert.deepEqual([a.role, b.role], before); } };
}

test('trade handler 1: request, add, lock and both confirms exchange assets and send exact v1 wire layouts', async () => {
  const h = harness(); await h.prepare();
  assert.equal(parse(h.last(h.a, 872)).role, h.b.role.id);
  assert.equal(parse(h.last(h.b, 872)).name, h.a.role.name);
  assert.equal(parse(h.last(h.a, 874)).gold, 0);
  const rows = h.packets.filter(p => p.ws === h.b && p.id === 873).map(parse);
  assert.ok(rows.some(p => p.role === h.a.role.id && p.items.length === 1 && p.items[0].id === 30101 && p.items[0].bind === false));
  assert.equal(parse(h.last(h.a, 876)).locked, true);
  await h.call(h.a, 10); await h.call(h.b, 10);
  assert.deepEqual(h.a.role.inventory.slots, []); assert.deepEqual(h.b.role.inventory.slots, [item()]);
  assert.equal(h.a.role.copper, 100); assert.equal(h.b.role.copper, 0);
  const ra = parse(h.last(h.a, 877)), rb = parse(h.last(h.b, 877));
  assert.equal(ra.ok, true); assert.equal(rb.ok, true); assert.equal(ra.copper, 100); assert.equal(rb.copper, 0);
  assert.deepEqual(rb.items, [{ id: 30101, count: 1 }]); assert.equal(ra.tradeId, rb.tradeId); assert.equal(ra.state, 6);
  for (const p of h.packets.filter(p => p.id >= 871 && p.id <= 877)) parse(p);
  assert.equal(h.trade.getSession(h.a), null);
});

test('trade handler 2: one confirm leaves every asset with its original owner', async () => {
  const h = harness(); await h.prepare(); const unchanged = h.unchanged();
  await h.call(h.a, 10);
  unchanged(); assert.equal(h.trade.getSession(h.a).session.state, 'accepted');
  assert.equal(h.packets.filter(p => p.id === 877 && parse(p).ok).length, 0);
});

test('trade handler 3: duplicate concurrent confirmations and completed replay never execute a second swap', async () => {
  const h = harness(), execute = h.coordinator.executeSwap; let calls = 0;
  h.coordinator.executeSwap = (...args) => { calls++; return execute(...args); };
  await h.prepare(); const aMeta = h.metadata(h.a), bMeta = h.metadata(h.b);
  await h.call(h.a, 10, undefined, aMeta); await h.call(h.a, 10, undefined, aMeta);
  assert.equal(calls, 0);
  await Promise.all([h.call(h.b, 10, undefined, bMeta), h.call(h.b, 10, undefined, bMeta)]);
  assert.equal(calls, 1); const unchanged = h.unchanged();
  await h.call(h.a, 10, undefined, aMeta); await h.call(h.b, 10, undefined, bMeta);
  unchanged(); assert.equal(calls, 1); assert.equal(h.a.role.copper, 100);
});

test('trade handler 4: disconnect during negotiation cancels both sides without granting refunds', async () => {
  const h = harness(); await h.open(); await h.call(h.a, 4, w => w.i16(100).i16(0));
  const unchanged = h.unchanged(); h.a.ready = false; h.clients.delete(h.a);
  h.trade.onDisconnect(h.a);
  unchanged(); assert.equal(h.trade.getSession(h.a), null); assert.equal(h.trade.getSession(h.b), null);
  const result = parse(h.last(h.b, 877)); assert.equal(result.ok, false); assert.equal(result.state, 7);
  h.trade.onDisconnect(h.a); unchanged();
});

test('trade handler 5: AddItem refuses bind=true without reserving or moving that item', async () => {
  const h = harness({ slotsA: [item(true)] }); await h.open(); const unchanged = h.unchanged();
  await h.call(h.a, 4, w => w.i16(100).i16(1));
  unchanged(); assert.deepEqual(h.trade.getSession(h.a).self.items, []);
});

test('trade handler: a full receiving bag rolls both sides back and returns to negotiation', async () => {
  const h = harness({ slotsB: fullBag() }); await h.prepare(); const unchanged = h.unchanged();
  await h.call(h.a, 10); await h.call(h.b, 10);
  unchanged(); const ctx = h.trade.getSession(h.a);
  assert.ok(ctx); assert.equal(ctx.session.state, 'negotiating'); assert.equal(ctx.self.lockedRevision, null); assert.equal(ctx.other.lockedRevision, null);
  assert.equal(h.packets.filter(p => p.id === 877 && parse(p).ok).length, 0);
  h.b.role.inventory.slots.pop();
  await h.call(h.a, 9); await h.call(h.b, 9); await h.call(h.a, 10); await h.call(h.b, 10);
  assert.equal(h.a.role.copper, 100); assert.equal(h.b.role.copper, 0);
});

test('trade handler: malformed lengths, legacy packets, unknown actions and trailing bytes change no assets', async () => {
  const h = harness(); const unchanged = h.unchanged();
  const valid = command(1, w => w.i32(h.b.role.id));
  const invalid = [Buffer.alloc(0), body(w => w.u8(1).i32(h.b.role.id)), valid.subarray(0, valid.length - 1),
    Buffer.concat([valid, Buffer.from([0])]), command(255)];
  for (const bytes of invalid) {
    try { await h.trade.handle(h.a, 870, bytes); } catch (error) { assert.ok(error instanceof Error); }
    unchanged(); assert.equal(h.trade.getSession(h.a), null);
  }
  assert.equal(h.packets.filter(p => p.id === 871).length, 0);
  assert.equal(await h.trade.handle(h.a, 999999, Buffer.alloc(0)), false);
});

test('trade handler: stale offer revisions and old session metadata cannot lock or confirm the current trade', async () => {
  const h = harness(); await h.open(); const stale = h.metadata(h.a);
  await h.call(h.b, 6, w => w.u8(1).f64(100));
  await h.call(h.a, 9, undefined, stale);
  assert.equal(h.trade.getSession(h.a).self.lockedRevision, null);
  const oldSession = h.metadata(h.a); await h.call(h.a, 3);
  await h.open(); const ctx = h.trade.getSession(h.a); assert.notEqual(ctx.session.tradeId, oldSession.tradeId);
  const unchanged = h.unchanged(); await h.call(h.a, 10, undefined, oldSession); unchanged();
  assert.equal(h.trade.getSession(h.a).session.state, 'negotiating');
});

test('trade handler: a wrong lock token cannot confirm even with the correct ID and revision', async () => {
  const h = harness(); await h.prepare(); const unchanged = h.unchanged();
  await h.call(h.a, 10, undefined, { ...h.metadata(h.a), lockToken: 'wrong-lock-token' });
  await h.call(h.b, 10);
  unchanged(); assert.notEqual(h.trade.getSession(h.a).session.state, 'committing');
});

test('trade handler: invite expires after 60 seconds and negotiation expires after 120 idle seconds', async () => {
  const h = harness(); await h.call(h.a, 1, w => w.i32(h.b.role.id));
  const invitation = parse(h.last(h.b, 871)); h.advance(60001); h.trade.sweep();
  await h.call(h.b, 2, w => w.u8(1).i32(h.a.role.id), invitation);
  assert.equal(h.trade.getSession(h.a), null);
  await h.open(); const unchanged = h.unchanged(); h.advance(120001); h.trade.sweep();
  unchanged(); assert.equal(h.trade.getSession(h.a), null); assert.equal(h.trade.getSession(h.b), null);
  assert.equal(parse(h.last(h.b, 877)).ok, false);
});

test('trade handler: disconnect while committing defers cancellation until the coordinator finishes', async () => {
  let release, persistenceCalls = 0;
  const h = harness({ persist: () => ++persistenceCalls === 1 ? new Promise(resolve => { release = resolve; }) : Promise.resolve() });
  await h.prepare(); const before = structuredClone([h.a.role, h.b.role]); await h.call(h.a, 10);
  const pending = h.call(h.b, 10); await Promise.resolve();
  assert.equal(h.trade.getSession(h.b).session.state, 'committing'); assert.equal(typeof release, 'function');
  h.a.ready = false; h.clients.delete(h.a); h.trade.onDisconnect(h.a);
  assert.ok(h.trade.getSession(h.b)); assert.deepEqual([h.a.role, h.b.role], before);
  release(); await pending;
  assert.equal(h.a.role.copper, 100); assert.equal(h.b.role.copper, 0); assert.deepEqual(h.b.role.inventory.slots, [item()]);
  assert.equal(parse(h.last(h.b, 877)).ok, true); assert.equal(persistenceCalls, 2);
});

test('trade handler: negative/NaN copper, gold and mount offers are refused without changing the offer', async () => {
  const h = harness(); await h.open(); const unchanged = h.unchanged();
  for (const amount of [-1, NaN, Infinity, 0.5, 0x80000000]) await h.call(h.b, 6, w => w.u8(1).f64(amount));
  await h.call(h.b, 6, w => w.u8(2).f64(1));
  await h.call(h.a, 7, w => w.i32(1)); await h.call(h.a, 8, w => w.i32(1));
  unchanged(); assert.equal(h.trade.getSession(h.b).self.copper, 0); assert.deepEqual(h.trade.getSession(h.a).self.items, []);
});

test('trade handler: post-swap persistence failure holds the session and retries persistence without spending twice', async () => {
  let persistCalls = 0;
  const h = harness({ persist: async () => { if (++persistCalls === 2) throw Error('checkpoint failed'); } });
  const execute = h.coordinator.executeSwap; let swaps = 0;
  h.coordinator.executeSwap = (...args) => { swaps++; return execute(...args); };
  await h.prepare(); await h.call(h.a, 10); await h.call(h.b, 10);
  assert.equal(swaps, 1); assert.equal(h.trade.getSession(h.a).session.state, 'committing');
  assert.equal(h.trade.isLocked(h.a), true); assert.equal(h.trade.isLocked(h.b), true);
  assert.equal(h.packets.filter(p => p.id === 877 && parse(p).ok).length, 0);
  const receiptId = h.trade.getSession(h.a).session.tradeId;
  assert.equal(h.a.role.tradeReceipts[receiptId].success, true);
  assert.deepEqual(h.a.role.tradeReceipts[receiptId], h.b.role.tradeReceipts[receiptId]);
  await h.call(h.b, 10);
  assert.equal(swaps, 1); assert.equal(persistCalls, 3); assert.equal(h.trade.getSession(h.a), null);
  assert.equal(h.a.role.copper, 100); assert.deepEqual(h.b.role.inventory.slots, [item()]);
  assert.equal(parse(h.last(h.b, 877)).ok, true);
});

test('trade handler: partial AddItem counts and RemoveItem preserve reservations until commit', async () => {
  const h = harness({ slotsA: [item(false, 5)] }); await h.open();
  await h.call(h.a, 4, w => w.i16(100).i16(3));
  assert.equal(h.trade.getSession(h.a).self.items[0].count, 3); assert.equal(h.a.role.inventory.slots[0].count, 5);
  await h.call(h.a, 5, w => w.i16(100).i16(100)); assert.deepEqual(h.trade.getSession(h.a).self.items, []);
  await h.call(h.a, 4, w => w.i16(100).i16(3)); await h.call(h.a, 9); await h.call(h.b, 9);
  await h.call(h.a, 10); await h.call(h.b, 10);
  assert.deepEqual(h.a.role.inventory.slots, [item(false, 2)]); assert.deepEqual(h.b.role.inventory.slots, [item(false, 3)]);
});

test('trade handler: crossed invitations are exclusive and Answer=0 releases both participants', async () => {
  const h = harness();
  const c = { ready: true, role: { ...structuredClone(h.b.role), id: ++nextRoleId, name: 'Người thứ ba' } };
  h.clients.add(c); const unchanged = h.unchanged();
  await h.call(h.a, 1, w => w.i32(h.b.role.id), EMPTY);
  const invitation = parse(h.last(h.b, 871)), tradeId = invitation.tradeId;
  for (const [from, to] of [[h.b, h.a], [c, h.a], [c, h.b], [h.a, c]]) {
    await h.call(from, 1, w => w.i32(to.role.id), EMPTY);
    assert.equal(h.trade.getSession(h.a).session.tradeId, tradeId);
    assert.equal(h.trade.getSession(h.b).session.tradeId, tradeId); assert.equal(h.trade.getSession(c), null);
  }
  await h.call(h.b, 2, w => w.u8(0).i32(h.a.role.id), invitation);
  unchanged(); assert.equal(h.trade.getSession(h.a), null); assert.equal(h.trade.getSession(h.b), null);
  assert.equal(parse(h.last(h.a, 877)).state, 7); assert.equal(parse(h.last(h.b, 877)).ok, false);
  await h.call(c, 1, w => w.i32(h.a.role.id), EMPTY);
  assert.ok(h.trade.getSession(c)); assert.notEqual(h.trade.getSession(c).session.tradeId, tradeId);
});

test('trade handler: the asset guard blocks writers while allowing reads and packet 870', async () => {
  const h = harness(); await h.open(); const unchanged = h.unchanged();
  for (const ws of [h.a, h.b]) {
    assert.equal(h.trade.isLocked(ws), true);
    for (const id of [260, 261, 262, 263, 264, 265, 267, 268, 467, 531, 841, 2402, 2403, 2041, 10061]) {
      assert.equal(h.trade.guard(ws, id, Buffer.alloc(16)), true, 'rejects mutating packet ' + id);
    }
    for (const id of [266, 269, 307, 370, 840, 1980, 2400, 2401, 870]) {
      assert.equal(h.trade.guard(ws, id, Buffer.alloc(0)), false, 'allows read/trade packet ' + id);
    }
    assert.equal(h.trade.guard(ws, 1345, Buffer.from([0])), false);
    assert.equal(h.trade.guard(ws, 1345, Buffer.from([1])), true);
    assert.equal(h.trade.guard(ws, 2520, Buffer.alloc(5)), false);
    assert.equal(h.trade.guard(ws, 2520, Buffer.from([1, 0, 0, 0, 0])), true);
  }
  unchanged(); await h.call(h.a, 3);
  assert.equal(h.trade.isLocked(h.a), false); assert.equal(h.trade.guard(h.a, 260, Buffer.alloc(16)), false);
});

test('trade handler: deferred jobs run once after BOTH role locks release on cancel and success', async t => {
  for (const outcome of ['cancel', 'success']) await t.test(outcome, async () => {
    const h = harness(), ran = [];
    assert.equal(h.trade.defer(h.a, () => assert.fail('an unqueued job must not execute')), false);
    if (outcome === 'success') await h.prepare(); else await h.open();
    const job = label => () => {
      assert.equal(h.trade.getSession(h.a), null); assert.equal(h.trade.getSession(h.b), null);
      assert.equal(h.trade.isLocked(h.a), false); assert.equal(h.trade.isLocked(h.b), false);
      assert.equal(h.trade.defer(h.a, () => assert.fail('released roles cannot enqueue a stale job')), false);
      assert.equal(h.inventory.grant(h.a.role, 30101, 1, { bind: false }), true);
      ran.push(label);
    };
    assert.equal(h.trade.defer(h.a, job('A')), true); assert.equal(h.trade.defer(h.b, job('B')), true);
    assert.deepEqual(ran, []);
    if (outcome === 'success') { await h.call(h.a, 10); assert.deepEqual(ran, []); await h.call(h.b, 10); }
    else await h.call(h.a, 3);
    assert.deepEqual(ran, ['A', 'B']); h.trade.onDisconnect(h.a); h.trade.sweep(); h.trade.close();
    assert.deepEqual(ran, ['A', 'B']);
  });
});

test('trade handler: fingerprints reject a replaced same-slot same-ID stack at Lock and Confirm', async t => {
  for (const point of ['Lock', 'Confirm']) await t.test(point, async () => {
    const h = harness({ slotsA: [item(false, 3)] }), execute = h.coordinator.executeSwap; let swaps = 0;
    h.coordinator.executeSwap = (...args) => { swaps++; return execute(...args); };
    await h.open(); await h.call(h.a, 4, w => w.i16(100).i16(1));
    if (point === 'Confirm') { await h.call(h.a, 9); await h.call(h.b, 9); }
    // Same type/slot and enough quantity, but a replacement stack is not the reserved instance.
    h.a.role.inventory.slots[0] = item(false, 2);
    const unchanged = h.unchanged();
    if (point === 'Lock') {
      await h.call(h.a, 9); assert.equal(h.trade.getSession(h.a).self.lockedRevision, null);
    } else {
      await h.call(h.a, 10); assert.equal(h.trade.getSession(h.a).session.state, 'negotiating');
    }
    unchanged(); assert.equal(swaps, 0); assert.equal(h.packets.filter(p => p.id === 877 && parse(p).ok).length, 0);
  });
});

test('trade handler: failed original checkpoint resets negotiation without starting a swap', async () => {
  let persistCalls = 0;
  const h = harness({ persist: async () => { if (++persistCalls === 1) throw Error('original snapshot failed'); } });
  const execute = h.coordinator.executeSwap; let swaps = 0;
  h.coordinator.executeSwap = (...args) => { swaps++; return execute(...args); };
  await h.prepare(); const unchanged = h.unchanged(); await h.call(h.a, 10); await h.call(h.b, 10);
  unchanged(); assert.equal(swaps, 0); assert.equal(persistCalls, 1);
  const ctx = h.trade.getSession(h.a);
  assert.equal(ctx.session.state, 'negotiating'); assert.equal(ctx.self.lockedRevision, null); assert.equal(ctx.other.confirmedRevision, null);
  assert.equal(h.packets.filter(p => p.id === 877 && parse(p).ok).length, 0);
  await h.call(h.a, 9); await h.call(h.b, 9); await h.call(h.a, 10); await h.call(h.b, 10);
  assert.equal(swaps, 1); assert.equal(h.a.role.copper, 100);
});

test('trade handler: five-minute absolute timeout applies even while offers keep the session active', async () => {
  const h = harness(); await h.open(); const unchanged = h.unchanged();
  for (let minute = 1; minute <= 4; minute++) {
    h.advance(60000); await h.call(h.b, 6, w => w.u8(1).f64(minute));
    assert.equal(h.trade.getSession(h.a).session.state, 'negotiating');
  }
  h.advance(59999); h.trade.sweep(); assert.ok(h.trade.getSession(h.a));
  h.advance(1); h.trade.sweep(); unchanged();
  assert.equal(h.trade.getSession(h.a), null); assert.equal(h.trade.getSession(h.b), null);
  assert.equal(parse(h.last(h.b, 877)).state, 7);
});

test('trade handler: an unregistered socket sharing a role ID cannot operate or cancel the bound socket session', async () => {
  const h = harness(); await h.prepare(); const meta = h.metadata(h.a), unchanged = h.unchanged();
  const stale = { ready: true, role: h.a.role }; h.clients.add(stale);
  assert.equal(h.trade.getSession(stale), null);
  for (const action of [3, 9, 10]) await h.call(stale, action, undefined, meta);
  h.trade.onDisconnect(stale);
  unchanged(); assert.equal(h.trade.getSession(h.a).session.state, 'locked');
  await h.call(h.a, 10); await h.call(h.b, 10); assert.equal(h.a.role.copper, 100);
});
