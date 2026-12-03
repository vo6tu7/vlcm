const { test } = require('node:test');
const assert = require('node:assert/strict');
const createInventory = require('../src/gameplay/inventory.cjs');
const createCoordinator = require('../src/gameplay/trade-coordinator.cjs');

const item = (id = 900001, count = 1, slot = 100) => ({ slot, id, count, bind: false });
const offer = (count = 1, slot = 100) => [{ slot, count }];
const fullBag = () => Array.from({ length: 30 }, (_, i) => ({ slot: 100 + i, id: 2001, count: 1 }));
function role(id, slots = [], copper = 0) {
  return { id, copper, wallet: { gold: 50, locked: 10, extra: { value: 1 } },
    inventory: { pages: 1, cooldown: 0, originalCatalogVersion: 1, slots } };
}
function setup(a = role(1, [item()]), b = role(2, [], 100)) {
  let saves = 0;
  const inventory = createInventory({ send: () => { throw new Error('Core must not send packets'); }, save: () => saves++ });
  const coordinator = createCoordinator({ inventory });
  return { a, b, inventory, coordinator, saves: () => saves };
}
function remember(...roles) {
  const snapshots = structuredClone(roles);
  const references = roles.map(r => [r.inventory, r.wallet]);
  return () => roles.forEach((r, i) => {
    assert.deepEqual(r, snapshots[i]);
    assert.equal(r.inventory, references[i][0]);
    assert.equal(r.wallet, references[i][1]);
  });
}

test('trade 1: A gives an item, B pays 100 copper, and receives a success receipt', async () => {
  const s = setup(), beforeA = structuredClone(s.a), beforeB = structuredClone(s.b);
  const oldInventory = s.a.inventory, oldWallet = s.a.wallet, started = Date.now();
  const receipt = await s.coordinator.executeSwap(s.a, offer(), 0, s.b, [], 100);
  assert.deepEqual(s.a.inventory.slots, []);
  assert.deepEqual(s.b.inventory.slots, [item()]);
  assert.equal(s.a.copper, 100);
  assert.equal(s.b.copper, 0);
  assert.deepEqual(s.a.wallet, beforeA.wallet);
  assert.deepEqual(s.b.wallet, beforeB.wallet);
  assert.notEqual(s.a.inventory, oldInventory);
  assert.notEqual(s.a.wallet, oldWallet);
  oldWallet.extra.value = 99;
  oldInventory.slots[0].count = 99;
  assert.equal(s.a.wallet.extra.value, 1);
  assert.equal(s.b.inventory.slots[0].count, 1);
  assert.match(receipt.tradeId, /^[0-9a-f-]{36}$/);
  assert.equal(receipt.roleA, s.a.id);
  assert.equal(receipt.roleB, s.b.id);
  assert.equal(receipt.success, true);
  assert.ok(receipt.timestamp >= started && receipt.timestamp <= Date.now());
  assert.equal(s.saves(), 0, 'drafts must not save either live role independently');
});

test('trade 2: B has a full 30/30 bag, so neither items nor copper change', async () => {
  const s = setup(role(1, [item()]), role(2, fullBag(), 100));
  const unchanged = remember(s.a, s.b);
  await assert.rejects(s.coordinator.executeSwap(s.a, offer(), 0, s.b, [], 100), /TransactionAborted: .*grant/);
  unchanged();
  assert.equal(s.saves(), 0);
  s.b.inventory.slots.pop();
  await s.coordinator.executeSwap(s.a, offer(), 0, s.b, [], 100);
  assert.equal(s.a.copper, 100, 'failed swaps release both role locks');
});

test('trade 3: transferred item retains bind=false beside a bound stack of the same ID', async () => {
  const s = setup(role(1, [item(900001, 3)]), role(2, [{ slot: 100, id: 900001, count: 5 }], 100));
  await s.coordinator.executeSwap(s.a, offer(2), 0, s.b, [], 100);
  assert.deepEqual(s.a.inventory.slots, [item(900001, 1)]);
  assert.deepEqual(s.b.inventory.slots, [
    { slot: 100, id: 900001, count: 5 }, item(900001, 2, 101),
  ]);
});

test('trade 4: overlapping Promise.all swaps lock by role ID across coordinator instances', async () => {
  const s = setup(role(1, [item(900001, 2)])), c = role(3, [], 100);
  const other = createCoordinator(), untouched = remember(c);
  const settle = promise => promise.then(value => ({ value }), error => ({ error }));
  const results = await Promise.all([
    settle(s.coordinator.executeSwap(s.a, offer(), 0, s.b, [], 100)),
    settle(other.executeSwap(s.a, offer(), 0, c, [], 100)),
  ]);
  assert.equal(results.filter(result => result.value?.success).length, 1);
  assert.equal(results[1].error.code, 'TRADE_LOCKED');
  assert.equal(s.a.inventory.slots[0].count, 1);
  assert.equal(s.a.copper, 100);
  assert.equal(s.b.copper, 0);
  untouched();
  const next = await other.executeSwap(s.a, offer(), 0, c, [], 100);
  assert.notEqual(next.tradeId, results[0].value.tradeId);
  assert.equal(s.a.copper, 200);
  assert.deepEqual(s.a.inventory.slots, []);
});

test('a full sender bag can receive copper after sending its item', async () => {
  const slots = fullBag(); slots[0] = item();
  const s = setup(role(1, slots));
  await s.coordinator.executeSwap(s.a, offer(), 0, s.b, [], 100);
  assert.equal(s.a.inventory.slots.length, 29);
  assert.equal(s.a.copper, 100);
});

test('both full bags free outgoing slots before granting incoming items', async () => {
  const slotsA = fullBag(), slotsB = fullBag();
  slotsA[0] = item(); slotsB[0] = item(900002);
  const s = setup(role(1, slotsA, 20), role(2, slotsB, 100));
  await s.coordinator.executeSwap(s.a, offer(), 20, s.b, offer(), 100);
  assert.equal(s.a.inventory.slots.length, 30);
  assert.equal(s.b.inventory.slots.length, 30);
  assert.deepEqual(s.a.inventory.slots.find(it => it.slot === 100), item(900002));
  assert.deepEqual(s.b.inventory.slots.find(it => it.slot === 100), item());
  assert.equal(s.a.copper, 100);
  assert.equal(s.b.copper, 20);
});

test('a failed second draft discards the first draft including its successful incoming grant', async () => {
  const slotsB = fullBag(); slotsB[0] = item(900002, 2);
  const s = setup(role(1, [item()]), role(2, slotsB, 100)), unchanged = remember(s.a, s.b);
  const grant = s.inventory.grant, calls = [];
  s.inventory.grant = (...args) => { calls.push(args[1]); unchanged(); return grant(...args); };
  await assert.rejects(s.coordinator.executeSwap(s.a, offer(), 0, s.b, offer(), 100), /TransactionAborted: .*grant/);
  assert.deepEqual(calls, [900002, 900001]);
  unchanged();
  assert.equal(s.saves(), 0);
});

test('missing items, invalid offers, bound items and instance metadata reject without mutation', async t => {
  const cases = [
    ['missing slot', [], offer(), 'ITEM_CHANGED'],
    ['wrong item ID', [item()], [{ slot: 100, id: 900002, count: 1 }], 'ITEM_CHANGED'],
    ['wrong itemId', [item()], [{ slot: 100, itemId: 900002, count: 1 }], 'ITEM_CHANGED'],
    ['not enough items', [item()], offer(2), 'ITEM_CHANGED'],
    ['zero count', [item()], offer(0), 'INVALID_OFFER'],
    ['fractional count', [item()], offer(0.5), 'INVALID_OFFER'],
    ['negative count', [item()], offer(-1), 'INVALID_OFFER'],
    ['duplicate slot', [item(900001, 2)], [...offer(), ...offer()], 'INVALID_OFFER'],
    ['bound item', [{ ...item(), bind: true }], offer(), 'UNTRADEABLE_ITEM'],
    ['implicitly bound item', [{ slot: 100, id: 900001, count: 1 }], offer(), 'UNTRADEABLE_ITEM'],
    ['equipment', [item(2001)], offer(), 'UNTRADEABLE_ITEM'],
    ['special metadata', [{ ...item(), opts: [{ type: 9, val: 2 }] }], offer(), 'UNTRADEABLE_ITEM'],
    ['unknown item', [item(999999999)], offer(), 'UNTRADEABLE_ITEM'],
    ['above stack limit', [item(900001, 100)], offer(100), 'UNTRADEABLE_ITEM'],
    ['too many lines', [item(900001, 6)], Array.from({ length: 6 }, () => offer()[0]), 'INVALID_OFFER'],
  ];
  for (const [name, slots, items, code] of cases) await t.test(name, async () => {
    const s = setup(role(1, slots)), unchanged = remember(s.a, s.b);
    await assert.rejects(s.coordinator.executeSwap(s.a, items, 0, s.b, [], 100), { code });
    unchanged();
  });
});

test('negative, unsafe, insufficient and overflowing copper all roll back both roles', async t => {
  for (const amount of [-1, 0.5, NaN, Infinity, '100', 0x80000000, 101]) await t.test(String(amount), async () => {
    const s = setup(), unchanged = remember(s.a, s.b);
    await assert.rejects(s.coordinator.executeSwap(s.a, offer(), 0, s.b, [], amount), { code: 'INVALID_COPPER' });
    unchanged();
  });
  const s = setup(role(1, [item()], Number.MAX_SAFE_INTEGER)), unchanged = remember(s.a, s.b);
  await assert.rejects(s.coordinator.executeSwap(s.a, offer(), 0, s.b, [], 100), { code: 'INVALID_COPPER' });
  unchanged();
});

test('an operation that mutates its draft then throws cannot leak partial transfers', async () => {
  const s = setup(), unchanged = remember(s.a, s.b), error = new Error('grant crashed');
  const grant = s.inventory.grant;
  s.inventory.grant = (...args) => { grant(...args); throw error; };
  await assert.rejects(s.coordinator.executeSwap(s.a, offer(), 0, s.b, [], 100), e => e === error);
  unchanged();
});

test('plain incoming items never merge into a recipient stack carrying instance metadata', async () => {
  const s = setup(role(1, [item()]), role(2, [{ ...item(), quality: 3 }], 100));
  const unchanged = remember(s.a, s.b);
  await assert.rejects(s.coordinator.executeSwap(s.a, offer(), 0, s.b, [], 100), { code: 'UNTRADEABLE_ITEM' });
  unchanged();
});

test('a publication error restores both inventories, wallets and copper', async () => {
  const s = setup(), unchanged = remember(s.a, s.b);
  Object.defineProperty(s.b, 'copper', { value: 100, writable: false, configurable: true, enumerable: true });
  await assert.rejects(s.coordinator.executeSwap(s.a, offer(), 0, s.b, [], 100), TypeError);
  unchanged();
  assert.equal(Object.getOwnPropertyDescriptor(s.b, 'copper').writable, false);
});

test('self trades and empty trades reject; disjoint concurrent swaps both succeed', async () => {
  const s = setup(), unchanged = remember(s.a, s.b);
  await assert.rejects(s.coordinator.executeSwap(s.a, offer(), 0, s.a, [], 0), { code: 'INVALID_ROLES' });
  await assert.rejects(s.coordinator.executeSwap(s.a, [], 0, s.b, [], 0), { code: 'EMPTY_TRADE' });
  unchanged();
  const c = role(3, [item()]), d = role(4, [], 100);
  const results = await Promise.all([
    s.coordinator.executeSwap(s.a, offer(), 0, s.b, [], 100),
    s.coordinator.executeSwap(c, offer(), 0, d, [], 100),
  ]);
  assert.ok(results.every(receipt => receipt.success));
  assert.notEqual(results[0].tradeId, results[1].tradeId);
});
