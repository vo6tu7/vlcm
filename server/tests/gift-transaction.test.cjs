const { test } = require('node:test');
const assert = require('node:assert/strict');
const createGift = require('../src/gameplay/gift.cjs');
const createInventory = require('../src/gameplay/inventory.cjs');
const { Writer } = require('../src/network/codec.cjs');

function setup(slots = []) {
  const notices = [], saved = [], packets = [];
  const role = { id: 100005, level: 1, claimedGifts: {}, wallet: { gold: 100, locked: 0 },
    inventory: { pages: 1, originalCatalogVersion: 1, slots } };
  const ws = { role };
  const send = (_, id, fn) => { const w = new Writer(); fn(w); packets.push({ id, body: w.bytes() }); };
  const inventory = createInventory({ send, save: () => {} });
  const gift = createGift({ send, inventory, save: () => saved.push(structuredClone(role)),
    notice: (_, text) => notices.push(text) });
  return { role, inventory, gift, notices, saved, packets,
    claim: () => gift.handle(ws, 1242, new Writer().i32(2).i32(201).bytes()),
    count: id => role.inventory.slots.filter(it => it.id === id).reduce((n, it) => n + it.count, 0) };
}

function fill(items, size = 30) {
  const slots = items.map(([id, count], i) => ({ slot: 100 + i, id, count }));
  while (slots.length < size) slots.push({ slot: 100 + slots.length, id: 2001, count: 1 });
  return slots;
}

test('gift 201: full bag rejects without claiming or changing any rewards', () => {
  const s = setup(fill([])), before = structuredClone(s.role);
  s.claim();
  assert.deepEqual(s.role, before);
  assert.equal(s.saved.length, 0);
  assert.ok(s.notices.some(n => n.includes('đầy')));
  assert.ok(!s.notices.some(n => n.includes('thành công')));
  assert.equal(s.packets.some(p => p.id === 241), false);
});

test('gift 201: deleting one item after a full-bag rejection permits all three rewards', () => {
  const s = setup(fill([[30101, 10], [30201, 20]])), before = structuredClone(s.role);
  s.claim();
  assert.deepEqual(s.role, before, 'partial existing stacks must also roll back');
  assert.equal(s.role.claimedGifts[201], undefined);
  s.role.inventory.slots.pop();
  s.claim();
  assert.equal(s.count(30101), 60); assert.equal(s.count(30201), 70); assert.equal(s.count(2010), 5);
  assert.equal(s.role.inventory.slots.length, 30);
  assert.ok(s.role.claimedGifts[201]); assert.equal(s.saved.length, 1);
  assert.ok(s.saved[0].claimedGifts[201], 'persist only the completed grant and claim together');
  const claimed = structuredClone(s.role);
  s.claim();
  assert.deepEqual(s.role, claimed, 'retrying a successful claim must not duplicate rewards');
  assert.equal(s.saved.length, 1);
});

test('gift 201: full bag succeeds when all three existing stacks have enough capacity', () => {
  const s = setup(fill([[30101, 10], [30201, 20], [2010, 3]]));
  s.claim();
  assert.equal(s.count(30101), 60); assert.equal(s.count(30201), 70); assert.equal(s.count(2010), 8);
  assert.equal(s.role.inventory.slots.length, 30); assert.equal(s.saved.length, 1);
  assert.ok(s.role.claimedGifts[201]);
});

test('gift 201: simulation includes stack overflow and capacity consumed by earlier awards', () => {
  const s = setup(fill([[30101, 9980], [30201, 9900]], 29)), before = structuredClone(s.role);
  s.claim();
  assert.deepEqual(s.role, before, 'one empty slot is consumed by the overflowing first award');
  assert.equal(s.saved.length, 0);
  s.role.inventory.slots.pop();
  s.claim();
  assert.equal(s.count(30101), 10030); assert.equal(s.count(30201), 9950); assert.equal(s.count(2010), 5);
  assert.deepEqual(s.role.inventory.slots.filter(it => it.id === 30101).map(it => it.count), [9999, 31]);
  assert.equal(s.role.inventory.slots.length, 30); assert.equal(s.saved.length, 1);
});

test('gift 201: a grant returning false after a partial mutation cannot alter the live role', () => {
  const s = setup(), before = structuredClone(s.role), grant = s.inventory.grant;
  let calls = 0;
  s.inventory.grant = (r, id, count) => { const ok = grant(r, id, count); return ++calls === 2 ? false : ok; };
  s.claim();
  assert.equal(calls, 2, 'stop at the first failed award');
  assert.deepEqual(s.role, before); assert.equal(s.saved.length, 0);
  assert.ok(!s.notices.some(n => n.includes('thành công')));
  s.inventory.grant = grant;
  s.claim();
  assert.equal(s.count(30101), 50); assert.equal(s.count(30201), 50); assert.equal(s.count(2010), 5);
  assert.ok(s.role.claimedGifts[201]); assert.equal(s.saved.length, 1);
});

test('gift 201: claimed is unset throughout every grant and set only after complete success', () => {
  const s = setup(), grant = s.inventory.grant;
  let calls = 0;
  s.inventory.grant = (r, id, count) => {
    assert.equal(s.role.claimedGifts[201], undefined);
    assert.equal(r.claimedGifts[201], undefined);
    calls++; return grant(r, id, count);
  };
  s.claim();
  assert.equal(calls, 3); assert.ok(s.role.claimedGifts[201]); assert.equal(s.saved.length, 1);
});
