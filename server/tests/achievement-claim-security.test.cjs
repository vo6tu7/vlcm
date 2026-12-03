'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const createTitles = require('../src/gameplay/titles.cjs');
const createInventory = require('../src/gameplay/inventory.cjs');
const { Writer } = require('../src/network/codec.cjs');

function harness(options = {}) {
  const packets = [], saves = [], control = {};
  const role = options.role || { id: 100001, name: 'AchievementTest', level: 10, scene: 20001,
    copper: 100, wallet: { gold: 50, locked: 10 }, combat: { hp: 100, buffs: {} },
    onlineMinutes: 120, achievements: { points: 0, done: {}, claimed: {}, progress: {} },
    inventory: { pages: 1, originalCatalogVersion: 1, cooldown: 0, slots: [] } };
  const ws = { ready: true, readyState: 1, role };
  const send = (peer, id, build) => { const w = new Writer(); build(w); packets.push({ peer, id, body: w.bytes() }); };
  const save = () => { if (control.failSave) throw Error('save failed'); saves.push(structuredClone(role)); };
  const inventory = createInventory({ send, save });
  const realTransaction = inventory.transaction;
  let transactions = 0;
  inventory.transaction = (...args) => { transactions++; return realTransaction(...args); };
  const titles = createTitles({ send, save, inventory, roles: () => [role], clients: new Set([ws]),
    stats: r => ({ hp: 1000 + (r.achievements?.points || 0) }), onChange() {} });
  const call = (id, aid) => titles.handle(ws, id, aid === undefined ? Buffer.alloc(0) : new Writer().i32(aid).bytes());
  const claim = (aid = 1031) => call(573, aid);
  const result = () => packets.filter(p => p.id === 583).map(p => [p.body.readInt32BE(), p.body[4]]);
  const itemCount = () => role.inventory.slots.filter(item => item.id === 1001).reduce((sum, item) => sum + item.count, 0);
  return { role, ws, packets, saves, control, inventory, titles, call, claim, result, itemCount,
    transactions: () => transactions };
}

test('achievement popup discoveries are coalesced once across maps and persisted reconnects', () => {
  const h = harness(); h.titles.ready(h.ws);
  assert.equal(h.packets.filter(p => p.id === 582).length, 1);
  assert.equal(h.packets.find(p => p.id === 582).body.readInt32BE(), 1031);
  assert.ok(h.role.achievements.notified?.[1031], 'notification state is persisted separately from claimed');
  assert.equal(h.role.achievements.claimed[1031], undefined);
  h.titles.ready(h.ws); h.role.scene = 20002; h.titles.ready(h.ws); h.titles.sync();
  assert.equal(h.packets.filter(p => p.id === 582).length, 1, 'no next-unclaimed backlog popup on map entry');
  const reconnect = harness({ role: JSON.parse(JSON.stringify(h.role)) }); reconnect.titles.ready(reconnect.ws);
  assert.equal(reconnect.packets.some(p => p.id === 582), false, 'dedupe survives socket/module replacement');
  h.role.level = 20; h.titles.ready(h.ws);
  assert.equal(h.packets.filter(p => p.id === 582).length, 2, 'a genuinely new completion still notifies');
});

test('UseTitle equips and syncs the title without claiming or re-notifying it', () => {
  const h = harness();
  h.call(572, 1031);
  assert.equal(h.role.achieveTitle, 1031); assert.equal(h.role.achieveTitleText, 'Bất Khả Chiến Bại');
  assert.equal(h.role.achievements.claimed[1031], undefined); assert.equal(h.itemCount(), 0);
  assert.ok(h.role.achievements.notified?.[1031]);
  assert.ok(h.packets.some(p => p.id === 581)); assert.ok(h.packets.some(p => p.id === 587));
  h.titles.ready(h.ws);
  assert.equal(h.packets.some(p => p.id === 582 && p.body.readInt32BE() === 1031), false);
});

test('Claim uses inventory.transaction and commits item, points, wallet and claimed exactly once', () => {
  const h = harness(); h.claim();
  assert.deepEqual(h.result(), [[1031, 1]]);
  assert.equal(h.transactions(), 1); assert.equal(h.itemCount(), 1);
  assert.ok(h.role.achievements.claimed[1031]); assert.equal(h.role.achievements.points, 3);
  assert.equal(h.role.wallet.locked, 13); assert.equal(h.role.combat.hp, 103);
  const before = structuredClone(h.role); h.claim();
  assert.deepEqual(h.result(), [[1031, 1], [1031, 0]]);
  assert.deepEqual(h.role, before); assert.equal(h.itemCount(), 1); assert.equal(h.transactions(), 1);
});

test('a full bag cannot consume achievement rewards or report success, and retry works', () => {
  const h = harness();
  h.role.inventory.slots = Array.from({ length: 30 }, (_, i) => ({ slot: 100 + i, id: 2001, count: 1 }));
  h.role.achieveTitle = 0; h.role.achieveTitleText = ''; h.titles.ready(h.ws);
  const before = structuredClone(h.role), refs = { a: h.role.achievements, w: h.role.wallet, c: h.role.combat, i: h.role.inventory };
  h.packets.length = 0; h.claim();
  assert.deepEqual(h.result(), [[1031, 0]]); assert.deepEqual(h.role, before);
  assert.equal(h.role.achievements, refs.a); assert.equal(h.role.wallet, refs.w);
  assert.equal(h.role.combat, refs.c); assert.equal(h.role.inventory, refs.i);
  assert.equal(h.packets.some(p => [240, 850].includes(p.id)), false, 'no success snapshots before commit');
  h.role.inventory.slots.pop(); h.claim(); assert.equal(h.itemCount(), 1);
  assert.deepEqual(h.result(), [[1031, 0], [1031, 1]]);
});

test('save exceptions restore every reward field and allow a later claim', () => {
  const h = harness(); h.titles.ready(h.ws); h.role.tpoint = 9;
  const before = structuredClone(h.role), refs = { a: h.role.achievements, w: h.role.wallet, c: h.role.combat, i: h.role.inventory };
  h.packets.length = 0; h.control.failSave = true;
  assert.doesNotThrow(() => h.claim());
  assert.deepEqual(h.role, before); assert.deepEqual(h.result(), [[1031, 0]]);
  assert.equal(h.role.achievements, refs.a); assert.equal(h.role.wallet, refs.w);
  assert.equal(h.role.combat, refs.c); assert.equal(h.role.inventory, refs.i);
  h.control.failSave = false; h.claim(); assert.equal(h.itemCount(), 1);
});

test('missing or zero online minutes never fabricate the 120 minute achievement', () => {
  for (const onlineMinutes of [undefined, 0, -1, NaN]) {
    const h = harness(); if (onlineMinutes === undefined) delete h.role.onlineMinutes; else h.role.onlineMinutes = onlineMinutes;
    h.titles.ready(h.ws); h.claim();
    assert.equal(h.role.achievements.done[1031], undefined);
    assert.equal(h.role.achievements.claimed[1031], undefined); assert.equal(h.itemCount(), 0);
    assert.deepEqual(h.result(), [[1031, 0]]);
  }
});

test('already earned legacy achievements remain claimable after removing fake online defaults', () => {
  const h = harness(); delete h.role.onlineMinutes; h.role.achievements.done[1031] = true;
  h.claim(); assert.deepEqual(h.result(), [[1031, 1]]); assert.equal(h.itemCount(), 1);
});

test('claimed achievements never emit a new-achievement popup on ready', () => {
  const h = harness(); h.claim(); h.titles.ready(h.ws);
  assert.equal(h.packets.some(p => p.id === 582 && p.body.readInt32BE() === 1031), false);
});

test('malformed UseTitle and Claim payloads do not hide a title or grant anything', () => {
  const h = harness(); h.call(572, 3001); const before = structuredClone(h.role);
  for (const id of [572, 573]) for (const b of [undefined, Buffer.alloc(0), Buffer.alloc(3), Buffer.alloc(5)]) {
    assert.doesNotThrow(() => h.titles.handle(h.ws, id, b));
    assert.deepEqual(h.role, before);
  }
  assert.equal(h.itemCount(), 0);
});

test('standalone achievement mutations preserve death-state restrictions', () => {
  const h = harness(); h.role.combat.hp = 0; const before = structuredClone(h.role);
  h.claim(); h.call(572, 1031);
  assert.deepEqual(h.role, before); assert.equal(h.itemCount(), 0);
});

test('changing maps never refills locked Tpoint that was already spent', () => {
  const h = harness(); h.claim(); h.role.wallet.locked = 0;
  h.titles.ready(h.ws); h.role.scene = 20002; h.titles.ready(h.ws);
  assert.equal(h.role.wallet.locked, 0, 'lifetime achievement points are not a minimum wallet balance');
  assert.equal(h.role.achievements.points, 3);
});

test('a claim without an item reward still commits through the transaction and rejects duplicates', () => {
  const h = harness(); h.claim(3001);
  assert.deepEqual(h.result(), [[3001, 1]]); assert.equal(h.transactions(), 1);
  assert.equal(h.role.achievements.points, 5); assert.equal(h.role.wallet.locked, 15);
  h.claim(3001); assert.deepEqual(h.result(), [[3001, 1], [3001, 0]]);
});

test('claiming before ready preserves legacy Tpoint while migrating it only once', () => {
  const h = harness(); h.role.wallet.locked = 0; h.role.tpoint = 9;
  h.claim(); assert.equal(h.role.wallet.locked, 12); assert.equal(h.role.tpoint, undefined);
  h.role.wallet.locked = 0; h.titles.ready(h.ws); assert.equal(h.role.wallet.locked, 0);
});
