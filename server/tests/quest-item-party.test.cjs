const { test } = require('node:test');
const assert = require('node:assert/strict');
const createInventory = require('../src/gameplay/inventory.cjs');
const { Writer } = require('../src/network/codec.cjs');
const reference = require('../../resolved-data/vcm-goods.json');
const expected = { 101111: 1, 101121: 2, 101131: 3, 101141: 4, 103111: 1, 103121: 2, 103131: 3, 103141: 4 };

for (const [key, party] of Object.entries(expected)) {
  const id = Number(key);
  test(`quest item ${id}: runtime party=${party} matches the source and equip enforces all four factions`, () => {
    const definition = createInventory.itemDefinitions.find(item => item.id === id), raw = reference.find(item => item.id === id);
    assert.equal(raw.party, party); assert.equal(definition.party, party);
    for (const playerParty of [1, 2, 3, 4]) {
      const role = { level: 1, party: playerParty, combat: { hp: 100 }, inventory: { pages: 1,
        originalCatalogVersion: 1, slots: [{ slot: 100, id, count: 1 }] } };
      let saves = 0;
      const inventory = createInventory({ save: () => saves++, self: () => {}, sheet: () => {},
        send: (_, packetId, fn) => { const w = new Writer(); fn(w); } });
      inventory.init(role);
      const before = structuredClone(role.inventory);
      inventory.handle({ role }, 261, new Writer().i16(100).u8(1).i16(0).bytes());
      if (playerParty === party) {
        assert.deepEqual(role.inventory.slots, [{ slot: definition.position, id, count: 1 }]);
        assert.equal(saves, 1);
      } else {
        assert.deepEqual(role.inventory, before, 'wrong faction cannot equip or lose an item'); assert.equal(saves, 0);
      }
    }
  });
}
