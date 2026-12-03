const { test } = require('node:test');
const assert = require('node:assert/strict');
const createInventory = require('../src/gameplay/inventory.cjs');

function setup(slots = []) {
  return {
    role: { wallet: { gold: 0, locked: 0 },
      inventory: { pages: 1, originalCatalogVersion: 1, slots } },
    inventory: createInventory({ send: () => {}, save: () => {} }),
  };
}

test('grant preserves bind=false from the source without merging into bound stacks', () => {
  const { role, inventory } = setup([{ slot: 100, id: 900001, count: 5 }]);
  const source = { slot: 120, id: 900001, count: 2, bind: false };
  assert.equal(inventory.grant(role, source.id, source.count, source), true);
  assert.deepEqual(role.inventory.slots, [
    { slot: 100, id: 900001, count: 5 },
    { slot: 101, id: 900001, count: 2, bind: false },
  ]);
  assert.equal(inventory.grant(role, 900001, 3, { bind: false }), true);
  assert.equal(role.inventory.slots[1].count, 5);
  assert.equal(inventory.grant(role, 900001, 1), true);
  assert.equal(role.inventory.slots[0].count, 6);
  assert.equal(role.inventory.slots[1].count, 5);
  assert.equal(source.slot, 120);
});

test('transaction grant keeps unbound items across split stacks and serialization', () => {
  const { role, inventory } = setup();
  inventory.transaction(role, tx => tx.grant(900001, 100, { bind: false }));
  const slots = JSON.parse(JSON.stringify(role)).inventory.slots;
  assert.deepEqual(slots.map(it => [it.count, it.bind]), [[99, false], [1, false]]);
});

test('hasSpace and grant respect binding when the bag is full', () => {
  const { role, inventory } = setup(Array.from({ length: 30 }, (_, i) =>
    ({ slot: 100 + i, id: 900001, count: 1 })));
  const before = structuredClone(role);
  assert.equal(inventory.hasSpace(role, 900001, 1, { bind: false }), false);
  assert.equal(inventory.grant(role, 900001, 1, { bind: false }), false);
  assert.deepEqual(role, before);
  assert.equal(inventory.hasSpace(role, 900001, 1), true);
});

test('bound grants cannot change an existing unbound stack into bound items', () => {
  const { role, inventory } = setup([{ slot: 100, id: 900001, count: 5, bind: false }]);
  assert.equal(inventory.grant(role, 900001, 1, { bind: true }), true);
  assert.deepEqual(role.inventory.slots, [
    { slot: 100, id: 900001, count: 5, bind: false },
    { slot: 101, id: 900001, count: 1, bind: true },
  ]);
});
