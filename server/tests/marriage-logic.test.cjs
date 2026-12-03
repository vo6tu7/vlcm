const { test } = require('node:test');
const assert = require('node:assert/strict');
const createMarriage = require('../src/gameplay/marriage.cjs');
const createInventory = require('../src/gameplay/inventory.cjs');

const COUPLE_SKILLS = [6001, 6002, 6003, 6004];
function role(id) {
  return { id, name: `Role ${id}`, sex: id % 2, level: 100, scene: 1, x: 10, y: 10,
    copper: 1000000, wallet: { gold: 1000, locked: 50 },
    inventory: { pages: 1, slots: [] }, known: { 123: { level: 3, slot: 2 } } };
}
function setup(t, options = {}) {
  const a = { ready: true, role: role(1) }, b = { ready: true, role: role(2) };
  const c = { ready: true, role: role(3) }, clients = new Set([a, b, c]);
  const records = [a.role, b.role, c.role], packets = [], notices = [], saves = [];
  let saveError = null;
  const api = createMarriage({ clients, roles: () => records, world: {},
    send(ws, id, build) {
      const values = [], writer = new Proxy({}, { get: () => (...args) => { values.push(...args); return writer; } });
      build?.(writer);
      packets.push({ ws, id, values });
    },
    notice: (ws, message) => notices.push({ ws, message }),
    save() { saves.push(structuredClone(records)); if (saveError) throw saveError; },
    ...options,
  });
  t.after(() => api.close?.());
  return { a, b, c, clients, records, packets, notices, saves, api,
    failSave(error) { saveError = error; },
    resetMessages() { packets.length = 0; notices.length = 0; },
    notified(ws) { return packets.some(p => p.ws === ws) || notices.some(n => n.ws === ws); },
  };
}
function remember(...roles) {
  const snapshots = roles.map(r => structuredClone(r));
  const references = roles.map(r => ({ known: r.known, inventory: r.inventory, wallet: r.wallet }));
  return () => roles.forEach((r, i) => {
    assert.deepEqual(r, snapshots[i]);
    assert.equal(r.known, references[i].known, 'failed marriage must preserve the previous skill object');
    assert.equal(r.inventory, references[i].inventory);
    assert.equal(r.wallet, references[i].wallet);
  });
}
function fails(operation) {
  let result, error;
  try { result = operation(); } catch (caught) { error = caught; }
  assert.ok(error || result?.ok === false, 'operation must reject or return { ok: false }');
  return { result, error };
}
function setupWithInventory(t) {
  let transactionCalls = 0, saves = 0, saveError;
  const inventory = createInventory({
    send() { throw new Error('a core inventory transaction must not send packets'); },
    save() { saves++; if (saveError) throw saveError; },
  });
  const transaction = inventory.transaction;
  inventory.transaction = (participant, change) => {
    transactionCalls++;
    return transaction(participant, change);
  };
  return { ...setup(t, { inventory }), inventory,
    transactionCalls: () => transactionCalls, transactionSaves: () => saves,
    failTransactionSave(error) { saveError = error; },
  };
}
function marry(s, jadeId = 0) {
  assert.equal(s.api.propose(s.a, s.b.role.id, jadeId).ok, true);
  assert.equal(s.api.accept(s.b, s.a.role.id, jadeId).ok, true);
}

test('marriage core retains legacy propose/accept, couple skills and divorce behavior', t => {
  const s = setup(t), beforeA = structuredClone(s.a.role), beforeB = structuredClone(s.b.role);
  assert.equal(s.api.propose(s.a, s.b.role.id, 0).ok, true);
  assert.equal(s.api.accept(s.b, s.a.role.id).ok, true);
  assert.equal(s.a.role.spouse.id, s.b.role.id);
  assert.equal(s.b.role.spouse.id, s.a.role.id);
  assert.equal(s.a.role.spouse.marriedAt, s.b.role.spouse.marriedAt);
  for (const participant of [s.a, s.b]) {
    for (const id of COUPLE_SKILLS) assert.deepEqual(participant.role.known[id], { level: 1, slot: 0 });
    assert.deepEqual(participant.role.known[123], { level: 3, slot: 2 });
  }
  assert.equal(s.api.isSpousePresent(s.a.role), true);
  assert.deepEqual(s.a.role.inventory, beforeA.inventory);
  assert.deepEqual(s.b.role.inventory, beforeB.inventory);
  assert.equal(s.api.divorce(s.a).ok, true);
  assert.equal(s.a.role.spouse, undefined);
  assert.equal(s.b.role.spouse, undefined);
  for (const participant of [s.a, s.b]) {
    for (const id of COUPLE_SKILLS) assert.equal(participant.role.known[id], undefined);
    assert.deepEqual(participant.role.known[123], { level: 3, slot: 2 });
  }
});

test('overlapping proposals cannot marry one recipient to two proposers', async t => {
  const s = setup(t);
  assert.equal(s.api.propose(s.a, s.b.role.id).ok, true);
  assert.equal(s.api.propose(s.c, s.b.role.id).ok, true);
  const results = await Promise.all([
    Promise.resolve().then(() => s.api.accept(s.b, s.a.role.id)),
    Promise.resolve().then(() => s.api.accept(s.b, s.c.role.id)),
  ]);
  assert.equal(results.filter(result => result.ok).length, 1);
  assert.equal(s.a.role.spouse.id, s.b.role.id);
  assert.equal(s.b.role.spouse.id, s.a.role.id);
  assert.equal(s.c.role.spouse, undefined);
  assert.equal(s.saves.length, 1);
});

test('accept rechecks that the proposer has not married somebody else', t => {
  const s = setup(t);
  assert.equal(s.api.propose(s.a, s.b.role.id).ok, true);
  s.a.role.spouse = { id: s.c.role.id, name: s.c.role.name, marriedAt: Date.now() };
  const unchanged = remember(s.a.role, s.b.role);
  fails(() => s.api.accept(s.b, s.a.role.id));
  unchanged();
  assert.equal(s.saves.length, 0);
});

test('accept rechecks the recipient and preserves an existing marriage', t => {
  const s = setup(t);
  assert.equal(s.api.propose(s.a, s.b.role.id).ok, true);
  s.b.role.spouse = { id: s.c.role.id, name: s.c.role.name, marriedAt: Date.now() };
  const unchanged = remember(s.a.role, s.b.role);
  fails(() => s.api.accept(s.b, s.a.role.id));
  unchanged();
  assert.equal(s.saves.length, 0);
});

test('second spouse publication throwing restores both roles before any success message', t => {
  const s = setup(t), original = new Error('second spouse setter failed');
  assert.equal(s.api.propose(s.a, s.b.role.id).ok, true);
  Object.defineProperty(s.a.role, 'spouse', {
    configurable: true, enumerable: true, get: () => undefined, set() { throw original; },
  });
  const unchanged = remember(s.a.role, s.b.role);
  const descriptor = Object.getOwnPropertyDescriptor(s.a.role, 'spouse');
  s.resetMessages();
  fails(() => s.api.accept(s.b, s.a.role.id));
  unchanged();
  assert.deepEqual(Object.getOwnPropertyDescriptor(s.a.role, 'spouse'), descriptor);
  assert.equal(s.saves.length, 0);
  assert.equal(s.packets.some(p => p.id === 108), false);
});

test('a failed second skill publication restores spouse and skills for both roles', t => {
  const s = setup(t), original = new Error('skill setter failed');
  assert.equal(s.api.propose(s.a, s.b.role.id).ok, true);
  delete s.a.role.known;
  Object.defineProperty(s.a.role, 'known', {
    configurable: true, enumerable: true, get: () => undefined, set() { throw original; },
  });
  const unchanged = remember(s.a.role, s.b.role);
  const descriptor = Object.getOwnPropertyDescriptor(s.a.role, 'known');
  s.resetMessages();
  fails(() => s.api.accept(s.b, s.a.role.id));
  unchanged();
  assert.deepEqual(Object.getOwnPropertyDescriptor(s.a.role, 'known'), descriptor);
  assert.equal(s.saves.length, 0);
  assert.equal(s.packets.some(p => p.id === 108), false);
});

test('save failure rolls back both complete roles and sends no marriage success broadcast', t => {
  const s = setup(t), original = new Error('marriage save failed');
  assert.equal(s.api.propose(s.a, s.b.role.id).ok, true);
  const unchanged = remember(s.a.role, s.b.role);
  s.failSave(original);
  s.resetMessages();
  fails(() => s.api.accept(s.b, s.a.role.id));
  unchanged();
  assert.equal(s.saves.length, 1);
  assert.equal(s.packets.some(p => p.id === 108), false);
  assert.equal(s.notices.some(n => /Chúc mừng|kết duyên/.test(n.message)), false);
});

test('rollback removes newly initialized skill objects when neither role had skills before', t => {
  const s = setup(t);
  delete s.a.role.known;
  delete s.b.role.known;
  assert.equal(s.api.propose(s.a, s.b.role.id).ok, true);
  const unchanged = remember(s.a.role, s.b.role);
  s.failSave(new Error('save unavailable'));
  fails(() => s.api.accept(s.b, s.a.role.id));
  unchanged();
  assert.equal(Object.hasOwn(s.a.role, 'known'), false);
  assert.equal(Object.hasOwn(s.b.role, 'known'), false);
});

test('cancel notifies the proposer and an accepted replay cannot resurrect the proposal', t => {
  const s = setup(t), unchanged = remember(s.a.role, s.b.role);
  assert.equal(s.api.propose(s.a, s.b.role.id, 0).ok, true);
  s.resetMessages();
  assert.equal(s.api.cancel(s.b, s.a.role.id).ok, true);
  assert.equal(s.notified(s.a), true, 'the proposer must learn that the proposal was refused');
  fails(() => s.api.accept(s.b, s.a.role.id));
  unchanged();
  assert.equal(s.saves.length, 0);
});

test('a third player cannot cancel somebody else\'s proposal', t => {
  const s = setup(t);
  assert.equal(typeof s.api.cancel, 'function');
  assert.equal(s.api.propose(s.a, s.b.role.id).ok, true);
  fails(() => s.api.cancel(s.c, s.a.role.id));
  assert.equal(s.api.accept(s.b, s.a.role.id).ok, true);
  assert.equal(s.b.role.spouse.id, s.a.role.id);
});

for (const disconnected of ['a', 'b']) {
  test(`disconnecting the ${disconnected === 'a' ? 'proposer' : 'recipient'} invalidates pending proposals across reconnect`, t => {
    const s = setup(t), ws = s[disconnected], other = disconnected === 'a' ? s.b : s.a;
    assert.equal(s.api.propose(s.a, s.b.role.id).ok, true);
    s.resetMessages();
    s.api.onDisconnect(ws);
    ws.ready = false;
    s.clients.delete(ws);
    assert.equal(s.notified(other), true, 'the remaining player must learn about cancellation');
    const reconnect = { ready: true, role: ws.role };
    s.clients.add(reconnect);
    const proposer = disconnected === 'a' ? reconnect : s.a;
    const recipient = disconnected === 'b' ? reconnect : s.b;
    fails(() => s.api.accept(recipient, proposer.role.id));
    assert.equal(s.a.role.spouse, undefined);
    assert.equal(s.b.role.spouse, undefined);
    assert.equal(s.saves.length, 0);
  });
}

test('sweep invalidates a proposal at its exact 60-second deadline', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 100000 });
  const s = setup(t), unchanged = remember(s.a.role, s.b.role);
  assert.equal(s.api.propose(s.a, s.b.role.id).ok, true);
  s.resetMessages();
  t.mock.timers.setTime(160000);
  s.api.sweep(Date.now());
  assert.equal(s.notified(s.a), true);
  assert.equal(s.notified(s.b), true);
  fails(() => s.api.accept(s.b, s.a.role.id));
  unchanged();
  assert.equal(s.saves.length, 0);
});

test('the 60-second timer cancels unanswered proposals without another request or manual sweep', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 100000 });
  const s = setup(t), unchanged = remember(s.a.role, s.b.role);
  assert.equal(s.api.propose(s.a, s.b.role.id).ok, true);
  s.resetMessages();
  t.mock.timers.tick(59999);
  assert.equal(s.notified(s.a), false);
  assert.equal(s.notified(s.b), false);
  t.mock.timers.tick(1);
  assert.equal(s.notified(s.a), true, 'expiry must notify the proposer automatically');
  assert.equal(s.notified(s.b), true, 'expiry must notify the recipient automatically');
  fails(() => s.api.accept(s.b, s.a.role.id));
  unchanged();
  assert.equal(s.saves.length, 0);
});

test('forced divorce charges exactly 2 million copper through inventory.transaction and cannot charge twice', t => {
  const s = setupWithInventory(t);
  s.a.role.copper = 3000000;
  marry(s);
  const beforeB = structuredClone(s.b.role), inventoryBefore = structuredClone(s.a.role.inventory);
  s.resetMessages();
  assert.equal(s.api.divorce(s.a, 1).ok, true);
  assert.equal(s.a.role.copper, 1000000);
  assert.equal(s.b.role.copper, beforeB.copper);
  assert.equal(s.transactionCalls(), 1);
  assert.equal(s.transactionSaves(), 1);
  assert.equal(s.saves.length, 1, 'the marriage saved once; the divorce saves through the inventory adapter');
  assert.deepEqual(s.a.role.inventory, inventoryBefore);
  assert.equal(s.a.role.spouse, undefined);
  assert.equal(s.b.role.spouse, undefined);
  for (const participant of [s.a, s.b]) {
    for (const id of COUPLE_SKILLS) assert.equal(participant.role.known[id], undefined);
    assert.deepEqual(participant.role.known[123], { level: 3, slot: 2 });
  }
  fails(() => s.api.divorce(s.a, 1));
  assert.equal(s.a.role.copper, 1000000);
  assert.equal(s.transactionCalls(), 1);
  assert.equal(s.transactionSaves(), 1);
});

test('forced divorce accepts the exact fee and leaves zero copper', t => {
  const s = setupWithInventory(t);
  s.a.role.copper = 2000000;
  marry(s);
  assert.equal(s.api.divorce(s.a, 1).ok, true);
  assert.equal(s.a.role.copper, 0);
  assert.equal(s.transactionCalls(), 1);
});

test('mode 0 divorce remains immediate and free without an inventory transaction', t => {
  const s = setupWithInventory(t);
  s.a.role.copper = 0;
  marry(s);
  assert.equal(s.api.divorce(s.a, 0).ok, true);
  assert.equal(s.a.role.copper, 0);
  assert.equal(s.a.role.spouse, undefined);
  assert.equal(s.b.role.spouse, undefined);
  assert.equal(s.transactionCalls(), 0);
});

test('forced divorce rejects insufficient and malformed balances without changing either role', async t => {
  for (const balance of [1999999, 0, -1, NaN, Infinity, 2000000.5, '2000000', undefined, null, Number.MAX_SAFE_INTEGER + 1]) {
    await t.test(String(balance), t => {
      const s = setupWithInventory(t);
      marry(s);
      s.a.role.copper = balance;
      const unchanged = remember(s.a.role, s.b.role);
      s.resetMessages();
      fails(() => s.api.divorce(s.a, 1));
      unchanged();
      assert.equal(s.transactionCalls(), 0);
      assert.equal(s.transactionSaves(), 0);
      assert.equal(s.saves.length, 1);
      assert.equal(s.packets.some(p => p.id === 896), false);
    });
  }
});

test('forced divorce cleans an offline spouse and both couple buffs while charging only the caller', t => {
  const s = setupWithInventory(t);
  s.a.role.copper = 3000000;
  s.a.role.combat = { hp: 100, buffs: { 6003: { until: Date.now() + 60000 }, 42: { until: 99 } } };
  s.b.role.combat = { hp: 200, buffs: { 6003: { until: Date.now() + 60000 }, 43: { until: 99 } } };
  marry(s);
  s.api.onDisconnect(s.b);
  s.b.ready = false;
  s.clients.delete(s.b);
  const spouseCopper = s.b.role.copper;
  s.resetMessages();
  assert.equal(s.api.divorce(s.a, 1).ok, true);
  assert.equal(s.a.role.copper, 1000000);
  assert.equal(s.b.role.copper, spouseCopper);
  for (const participant of [s.a, s.b]) {
    assert.equal(participant.role.spouse, undefined);
    for (const id of COUPLE_SKILLS) assert.equal(participant.role.known[id], undefined);
    assert.equal(participant.role.combat.buffs[6003], undefined);
  }
  assert.deepEqual(s.a.role.combat.buffs[42], { until: 99 });
  assert.deepEqual(s.b.role.combat.buffs[43], { until: 99 });
  assert.equal(s.notified(s.b), false);
  assert.equal(s.transactionCalls(), 1);
  assert.equal(s.transactionSaves(), 1);
});

test('forced divorce rolls back the fee and both roles if the second skill setter throws', t => {
  const s = setupWithInventory(t), original = new Error('second divorce skill setter failed');
  s.a.role.copper = 3000000;
  s.a.role.combat = { hp: 100, buffs: { 6003: { until: Date.now() + 60000 } } };
  s.b.role.combat = { hp: 200, buffs: { 6003: { until: Date.now() + 60000 } } };
  marry(s);
  const previousKnown = s.b.role.known;
  Object.defineProperty(s.b.role, 'known', {
    configurable: true, enumerable: true, get: () => previousKnown, set() { throw original; },
  });
  const unchanged = remember(s.a.role, s.b.role);
  const descriptor = Object.getOwnPropertyDescriptor(s.b.role, 'known');
  const combat = [s.a.role.combat, s.b.role.combat];
  s.resetMessages();
  const failed = fails(() => s.api.divorce(s.a, 1));
  if (failed.error) assert.equal(failed.error, original);
  unchanged();
  assert.equal(s.a.role.combat, combat[0]);
  assert.equal(s.b.role.combat, combat[1]);
  assert.deepEqual(Object.getOwnPropertyDescriptor(s.b.role, 'known'), descriptor);
  assert.equal(s.transactionCalls(), 1);
  assert.equal(s.transactionSaves(), 0);
  assert.equal(s.packets.some(p => p.id === 896), false);
  assert.equal(s.notices.some(n => /chính thức ly hôn|Đã ly hôn/.test(n.message)), false);
});

test('forced divorce save failure restores fee, inventory references and the complete online/offline relation', async t => {
  for (const offline of [false, true]) await t.test(offline ? 'offline spouse' : 'online spouse', t => {
    const s = setupWithInventory(t), original = new Error('forced divorce save failed');
    s.a.role.copper = 3000000;
    s.a.role.combat = { hp: 100, buffs: { 6003: { until: Date.now() + 60000 } } };
    s.b.role.combat = { hp: 200, buffs: { 6003: { until: Date.now() + 60000 } } };
    marry(s);
    if (offline) { s.b.ready = false; s.clients.delete(s.b); }
    const unchanged = remember(s.a.role, s.b.role);
    const combat = [s.a.role.combat, s.b.role.combat];
    const spouses = [s.a.role.spouse, s.b.role.spouse];
    s.failTransactionSave(original);
    s.resetMessages();
    const failed = fails(() => s.api.divorce(s.a, 1));
    if (failed.error) assert.equal(failed.error, original);
    unchanged();
    assert.equal(s.a.role.combat, combat[0]);
    assert.equal(s.b.role.combat, combat[1]);
    assert.equal(s.a.role.spouse, spouses[0]);
    assert.equal(s.b.role.spouse, spouses[1]);
    assert.equal(s.transactionCalls(), 1);
    assert.equal(s.transactionSaves(), 1);
    assert.equal(s.packets.some(p => p.id === 896), false);
    assert.equal(s.notices.some(n => /chính thức ly hôn|Đã ly hôn/.test(n.message)), false);
  });
});

test('an incorrect jade answer cannot accept or discard a pending proposal with the correct jade', t => {
  const s = setup(t), unchanged = remember(s.a.role, s.b.role);
  assert.equal(s.api.propose(s.a, s.b.role.id, 22001).ok, true);
  fails(() => s.api.accept(s.b, s.a.role.id, 22002));
  unchanged();
  assert.equal(s.saves.length, 0);
  assert.equal(s.api.accept(s.b, s.a.role.id, 22001).ok, true);
  assert.equal(s.a.role.spouse.jadeId, 22001);
  assert.equal(s.b.role.spouse.jadeId, 22001);
});

test('accept rejects players who move to another scene or outside proposal range', async t => {
  for (const move of ['scene', 'range']) await t.test(move, t => {
    const s = setup(t);
    assert.equal(s.api.propose(s.a, s.b.role.id).ok, true);
    if (move === 'scene') s.a.role.scene++;
    else s.a.role.x += 7;
    const unchanged = remember(s.a.role, s.b.role);
    fails(() => s.api.accept(s.b, s.a.role.id));
    unchanged();
    assert.equal(s.saves.length, 0);
  });
});

test('replacing a proposal clears its original timer and keeps only the new jade valid', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 100000 });
  const s = setup(t);
  assert.equal(s.api.propose(s.a, s.b.role.id, 22001).ok, true);
  t.mock.timers.tick(30000);
  assert.equal(s.api.propose(s.a, s.b.role.id, 22002).ok, true);
  s.resetMessages();
  t.mock.timers.tick(30000);
  assert.equal(s.notified(s.a), false, 'the old deadline must not expire the replacement');
  assert.equal(s.notified(s.b), false);
  fails(() => s.api.accept(s.b, s.a.role.id, 22001));
  assert.equal(s.api.accept(s.b, s.a.role.id, 22002).ok, true);
  assert.equal(s.a.role.spouse.jadeId, 22002);
});
