const { test } = require('node:test');
const assert = require('node:assert/strict');
const createGift = require('../src/gameplay/gift.cjs');
const createInventory = require('../src/gameplay/inventory.cjs');
const { Writer } = require('../src/network/codec.cjs');

function setup({ legacy = false, checkpoint } = {}) {
  const role = { id: 810002, level: 1, claimedGifts: {}, wallet: { gold: 100, locked: 0 },
    quests: { active: [123] }, inventory: { pages: 1, originalCatalogVersion: 1, slots: [] } };
  const ws = { role }, inventorySaves = [], giftSaves = [], packets = [], notices = [];
  const send = (_, id, fn) => { const w = new Writer(); fn(w); packets.push({ id, body: w.bytes() }); };
  const inventory = createInventory({ send, save: () => {
    inventorySaves.push(structuredClone(role));
    checkpoint?.(role);
  } });
  const injected = legacy ? { grant: (...args) => inventory.grant(...args), snapshot: ws => inventory.snapshot(ws) } : inventory;
  const gift = createGift({ send, inventory: injected, save: () => {
    giftSaves.push(structuredClone(role));
    checkpoint?.(role);
  }, notice: (_, text) => notices.push(text) });
  return { role, inventory, injected, inventorySaves, giftSaves, packets, notices,
    claim: () => gift.handle(ws, 1242, new Writer().i32(2).i32(201).bytes()),
    count: id => role.inventory.slots.filter(it => it.id === id).reduce((n, it) => n + it.count, 0) };
}

test('gift delegates its complete reward batch to one inventory transaction', () => {
  const s = setup(), transaction = s.inventory.transaction, batches = [];
  s.inventory.transaction = (role, apply) => transaction(role, tx => {
    assert.equal(role, s.role);
    const awards = [];
    batches.push(awards);
    return apply({ ...tx, grant(id, count) {
      assert.equal(s.role.claimedGifts[201], undefined);
      awards.push([id, count]);
      return tx.grant(id, count);
    } });
  });
  s.claim();
  assert.deepEqual(batches, [[[30101, 50], [30201, 50], [2010, 5]]]);
  assert.equal(s.count(30101), 50);
  assert.equal(s.count(30201), 50);
  assert.equal(s.count(2010), 5);
  assert.ok(s.role.claimedGifts[201]);
  assert.equal(s.inventorySaves.length, 1);
  assert.equal(s.inventorySaves[0].claimedGifts[201], undefined);
  assert.equal(s.giftSaves.length, 1);
  assert.deepEqual(s.giftSaves[0], s.role);
  assert.deepEqual(s.role.quests, { active: [123] });
  assert.ok(s.packets.some(packet => packet.id === 241));
  assert.ok(s.notices.includes('Nhận thưởng thành công!'));
  const after = structuredClone(s.role);
  s.claim();
  assert.deepEqual(s.role, after);
  assert.equal(batches.length, 1);
  assert.equal(s.inventorySaves.length, 1);
  assert.equal(s.giftSaves.length, 1);
});

test('gift transaction discards a late grant that mutates staged inventory then returns false', () => {
  const s = setup(), before = structuredClone(s.role), reference = s.role.inventory;
  const grant = s.inventory.grant;
  let calls = 0;
  s.inventory.grant = (role, id, count) => {
    const result = grant(role, id, count);
    return ++calls === 2 ? false : result;
  };
  s.claim();
  assert.equal(calls, 2);
  assert.deepEqual(s.role, before);
  assert.equal(s.role.inventory, reference);
  assert.equal(s.inventorySaves.length, 0);
  assert.equal(s.giftSaves.length, 0);
  assert.equal(s.packets.length, 0);
  assert.ok(s.notices.some(text => text.includes('đầy')));
  assert.ok(!s.notices.includes('Nhận thưởng thành công!'));
});

test('gift transaction preserves an unexpected grant error and leaves rewards and claim unchanged', () => {
  const s = setup(), before = structuredClone(s.role), reference = s.role.inventory;
  const grant = s.inventory.grant, original = new Error('gift custom grant failure'), stack = original.stack;
  let calls = 0;
  s.inventory.grant = (role, id, count) => {
    const result = grant(role, id, count);
    if (++calls === 2) throw original;
    return result;
  };
  assert.throws(s.claim, error => error === original && error.stack === stack);
  assert.deepEqual(s.role, before);
  assert.equal(s.role.inventory, reference);
  assert.equal(s.inventorySaves.length, 0);
  assert.equal(s.giftSaves.length, 0);
  assert.equal(s.packets.length, 0);
  assert.equal(s.notices.length, 0);
});

test('gift supports a legacy grant and snapshot injection through the shared transaction runner', () => {
  const s = setup({ legacy: true }), before = structuredClone(s.role);
  const grant = s.injected.grant;
  let calls = 0;
  s.injected.grant = (role, id, count) => {
    const result = grant(role, id, count);
    return ++calls === 2 ? false : result;
  };
  s.claim();
  assert.deepEqual(s.role, before);
  assert.equal(calls, 2);
  assert.equal(s.giftSaves.length, 0);
  s.injected.grant = grant;
  s.claim();
  assert.equal(s.count(30101), 50);
  assert.equal(s.count(30201), 50);
  assert.equal(s.count(2010), 5);
  assert.ok(s.role.claimedGifts[201]);
  assert.equal(s.inventorySaves.length, 0, 'the legacy fallback uses the central runner without inventory persistence');
  assert.equal(s.giftSaves.length, 1);
});

test('gift and inventory dirty notifications coalesce into a checkpoint containing the completed claim', async () => {
  const checkpoints = [];
  let queued = false, dirty = 0;
  const s = setup({ checkpoint(role) {
    dirty++;
    if (queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; checkpoints.push(structuredClone(role)); });
  } });
  s.claim();
  assert.equal(dirty, 2);
  assert.equal(checkpoints.length, 0);
  await Promise.resolve();
  assert.equal(checkpoints.length, 1);
  assert.deepEqual(checkpoints[0], s.role);
  assert.ok(checkpoints[0].claimedGifts[201]);
  assert.deepEqual(checkpoints[0].inventory.slots.map(item => [item.id, item.count]),
    [[30101, 50], [30201, 50], [2010, 5]]);
});
