const { test } = require('node:test');
const assert = require('node:assert/strict');
const createInventory = require('../src/gameplay/inventory.cjs');
const { Writer } = require('../src/network/codec.cjs');

function setup({ level = 1, party = 3, itemId = 101411, count = 1 } = {}) {
  const notices = [];
  let saves = 0, sheets = 0;
  const role = { level, party, combat: { hp: 100 }, inventory: { pages: 1,
    originalCatalogVersion: 1, cooldown: 0,
    slots: [{ slot: 1, id: 2001, count: 1 }, { slot: 100, id: itemId, count }] } };
  const ws = { role };
  const inventory = createInventory({ save: () => saves++, self: () => {},
    sheet: () => sheets++, send: (_, id, fn) => {
      const w = new Writer(); fn(w); const body = w.bytes();
      if (id === 112) notices.push(body.toString('utf8', 3));
    } });
  inventory.init(role);
  return { role, inventory, notices, saves: () => saves, sheets: () => sheets,
    call: (slot, kind = 1, target = 0) => inventory.handle(ws, 261, new Writer().i16(slot).u8(kind).i16(target).bytes()),
    snapshot: () => ({ inventory: structuredClone(role.inventory), bonuses: inventory.bonuses(role) }) };
}

for (const [name, config, message] of [
  ['level is checked before faction', { level: 1, party: 3 }, 'cấp'],
  ['wrong faction is rejected at the required level', { level: 60, party: 3 }, 'môn phái'],
]) {
  test('equipment requirements: ' + name, () => {
    const s = setup(config), before = s.snapshot();
    s.call(100);
    assert.deepEqual(s.snapshot(), before, 'failed equip must preserve inventory and bonuses');
    assert.equal(s.saves(), 0); assert.equal(s.sheets(), 0);
    assert.ok(s.notices.at(-1)?.includes(message), 'report only the first failed requirement');
  });
}

test('equipment requirements: nonexistent definitions reject before level/faction and preserve state', () => {
  const s = setup({ itemId: 999999999 }), before = s.snapshot();
  s.call(100);
  assert.deepEqual(s.snapshot(), before); assert.equal(s.saves(), 0);
});

test('equipment requirements: only a matching body destination can be requested', () => {
  const s = setup({ level: 60, party: 1 }), before = s.snapshot();
  s.call(100, 1, 3);
  assert.deepEqual(s.snapshot(), before, 'a weapon request cannot target an armor slot');
  assert.equal(s.saves(), 0);
});

test('equipment requirements: an equipment stack cannot be moved into one worn slot', () => {
  const s = setup({ level: 60, party: 1, count: 2 }), before = s.snapshot();
  s.call(100);
  assert.deepEqual(s.snapshot(), before); assert.equal(s.saves(), 0);
});

test('equipment requirements: a corrupt occupied destination is rejected before either item moves', () => {
  const s = setup({ level: 60, party: 1 });
  s.role.inventory.slots[0].id = 900001;
  const before = s.snapshot(); s.call(100);
  assert.deepEqual(s.snapshot(), before); assert.equal(s.saves(), 0);
});

test('equipment requirements: valid swap is atomic and conserves both item instances', () => {
  const s = setup({ level: 60, party: 1 });
  s.call(100);
  assert.deepEqual(s.role.inventory.slots, [{ slot: 100, id: 2001, count: 1 }, { slot: 1, id: 101411, count: 1 }]);
  assert.equal(s.saves(), 1); assert.equal(s.sheets(), 1);
  s.call(1, 2, 101);
  assert.ok(s.role.inventory.slots.some(it => it.slot === 101 && it.id === 101411));
  assert.equal(s.inventory.bonuses(s.role).atk, 0);
});

test('equipment requirements: neutral equipment has no faction restriction', () => {
  const s = setup({ level: 1, party: 3, itemId: 2002 });
  s.call(100);
  assert.ok(s.role.inventory.slots.some(it => it.id === 2002 && it.slot === 3));
  assert.equal(s.saves(), 1);
});

test('equipment requirements: full bag permits a valid in-place swap but rejects unequip', () => {
  const s = setup({ level: 60, party: 1 });
  for (let i = 101; i < 130; i++) s.role.inventory.slots.push({ slot: i, id: 900001, count: 99 });
  s.call(100);
  assert.ok(s.role.inventory.slots.some(it => it.slot === 1 && it.id === 101411));
  const before = s.snapshot(), saves = s.saves();
  s.call(1, 2, 0);
  assert.deepEqual(s.snapshot(), before, 'automatic unequip cannot discard or overwrite items');
  s.call(1, 2, 110);
  assert.deepEqual(s.snapshot(), before, 'explicit occupied bag target is also rejected');
  assert.equal(s.saves(), saves);
});

test('equipment data scan: runtime definitions contain no unimplemented attribute or gender limits', () => {
  const keys = [...new Set(createInventory.itemDefinitions.flatMap(d => Object.keys(d)))];
  assert.deepEqual(keys.filter(k => /^(limit|require|need)/i.test(k)), ['limitGrade']);
  assert.equal(keys.some(k => /^(sex|gender|limitStr|limitDex|limitGender)$/i.test(k)), false);
});
