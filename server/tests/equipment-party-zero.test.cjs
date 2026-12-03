const { test } = require('node:test');
const assert = require('node:assert/strict');
const createInventory = require('../src/gameplay/inventory.cjs');
const { Writer } = require('../src/network/codec.cjs');

for (const party of [1, 2, 3]) {
  test(`equipment party=0: faction ${party} can equip an explicitly unrestricted item`, () => {
    const definition = createInventory.itemDefinitions.find(d => d.id === 60100);
    assert.ok(definition, 'Giang Đối Bội must exist in the actual runtime catalog');
    assert.equal(definition.party, 0, 'exercise explicit party=0, not an absent party field');
    const role = { level: 1, party, combat: { hp: 100 }, inventory: { pages: 1,
      originalCatalogVersion: 1, slots: [{ slot: 100, id: definition.id, count: 1 }] } };
    const packets = [];
    let saves = 0, sheets = 0;
    const inventory = createInventory({ save: () => saves++, self: () => {}, sheet: () => sheets++,
      send: (_, id, fn) => { const w = new Writer(); fn(w); packets.push(id); } });
    inventory.init(role);
    const handled = inventory.handle({ role }, 261, new Writer().i16(100).u8(1).i16(0).bytes());
    assert.equal(handled, true);
    assert.deepEqual(role.inventory.slots, [{ slot: definition.position, id: definition.id, count: 1 }]);
    assert.equal(saves, 1); assert.equal(sheets, 1);
    assert.equal(packets.includes(112), false, 'unrestricted equipment must not receive a rejection notice');
  });
}
