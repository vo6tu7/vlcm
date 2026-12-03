const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Writer } = require('../src/network/codec.cjs');
const itemBuffs = require('../src/gameplay/item-buffs.cjs');
const createInv = require('../src/gameplay/inventory.cjs');
const monsters = require('../src/gameplay/monsters.cjs');
const createMounts = require('../src/gameplay/mounts.cjs');

test('HP/MP/PP potions and Chân Khí pills work and restore resources', () => {
  const packets = [];
  const ws = {
    role: {
      scene: 20002,
      x: 50,
      y: 50,
      combat: { hp: 500, mp: 200, pp: 30 },
      inventory: {
        pages: 1,
        slots: [
          { slot: 100, id: 30101, count: 5 }, // Quy Đơn (+300 HP)
          { slot: 101, id: 30201, count: 5 }, // Ninh Hoàn (+200 MP)
          { slot: 102, id: 30301, count: 5 }, // Linh Lộ (+20 PP)
          { slot: 103, id: 2010, count: 2 },  // Chân Khí Đơn (+1000 Qi)
        ],
        cooldown: 0
      },
      zhenqi: { now: 500, max: 1000000 },
      wallet: { gold: 0, tpoint: 0 }
    }
  };
  let saved = 0;
  const inv = createInv({
    send: (p, id, fn) => {
      const w = new Writer();
      fn(w);
      packets.push({ id, b: w.bytes() });
    },
    save: () => saved++,
    stats: () => ({ hp: 1000, mp: 500, pp: 100 }),
    mana: () => ws.role.combat.mp,
    self: () => {},
    sheet: () => {},
    resources: () => {}
  });
  inv.init(ws.role);

  // 1. Use 30101 (Quy Đơn): packet 260 = itemId(30101) + slot(100) + count(1)
  inv.handle(ws, 260, new Writer().i32(30101).i16(100).i32(1).bytes());
  assert.equal(ws.role.combat.hp, 800, 'HP restored from 500 to 800 (+300)');
  assert.equal(ws.role.inventory.slots.find(s => s.id === 30101).count, 4);

  // Cooldown reset for next test
  ws.role.inventory.cooldown = 0;

  // 2. Use 30201 (Ninh Hoàn): packet 260 = itemId(30201) + slot(101) + count(1)
  inv.handle(ws, 260, new Writer().i32(30201).i16(101).i32(1).bytes());
  assert.equal(ws.role.combat.mp, 400, 'MP restored from 200 to 400 (+200)');
  assert.equal(ws.role.inventory.slots.find(s => s.id === 30201).count, 4);

  // Cooldown reset
  ws.role.inventory.cooldown = 0;

  // 3. Use 30301 (Linh Lộ): packet 260 = itemId(30301) + slot(102) + count(1)
  inv.handle(ws, 260, new Writer().i32(30301).i16(102).i32(1).bytes());
  assert.equal(ws.role.combat.pp, 50, 'PP restored from 30 to 50 (+20)');
  assert.equal(ws.role.inventory.slots.find(s => s.id === 30301).count, 4);

  // 4. Use 2010 (Chân Khí Đơn): packet 260 = itemId(2010) + slot(103) + count(2)
  inv.handle(ws, 260, new Writer().i32(2010).i16(103).i32(2).bytes());
  assert.equal(ws.role.zhenqi.now, 2500, 'Zhenqi increased by 2000 (500 + 1000*2)');
  assert.equal(ws.role.inventory.slots.find(s => s.id === 2010), undefined, 'Chân khí pills consumed completely');
  assert.ok(packets.some(p => p.id === 751), 'sent packet 751 for zhenqi update');
});

test('EXP multiplier handles 1101 (x2), 1104 (x5) and 1105 (x10)', () => {
  const t = 1000000;
  const roleNone = { combat: { effects: {} } };
  assert.equal(itemBuffs.expMultiplier(roleNone, t), 1);

  const roleX2 = { combat: { effects: { 1101: { until: t + 5000 } } } };
  assert.equal(itemBuffs.expMultiplier(roleX2, t), 2);

  const roleX5 = { combat: { effects: { 1104: { until: t + 5000 } } } };
  assert.equal(itemBuffs.expMultiplier(roleX5, t), 5);

  const roleX10 = { combat: { effects: { 1105: { until: t + 5000 } } } };
  assert.equal(itemBuffs.expMultiplier(roleX10, t), 10);
});

test('Boss/elite monsters yield scaled rewards', () => {
  const normal = { cfgId: 1000, level: 10, type: 1 };
  const boss = { cfgId: 1040, level: 10, type: 2 };

  // Access internal rewards function via allSpawns result or direct definition
  const allSpawns = monsters.allSpawns;
  assert.ok(typeof allSpawns === 'function');
  const dummyGrid = { solid: () => false, canStep: () => true, w: 100, h: 100 };
  const spawns20001 = monsters.spawns(20001, dummyGrid);
  const normalSpawn = spawns20001.find(m => m.type !== 2 && m.exp > 0);
  const bossSpawn = spawns20001.find(m => m.type === 2);

  if (normalSpawn && bossSpawn) {
    assert.ok(bossSpawn.exp > normalSpawn.exp * 2, 'boss exp should be significantly higher than normal');
  }
});

test('wild horses exist and spawn across multiple maps (20003, 20009, 20030)', () => {
  const wildMounts = require('../data/wild-mounts.json');
  const scenes = new Set(wildMounts.map(m => m.scene));
  assert.ok(scenes.has(20030), 'has horses in 20030');
  assert.ok(scenes.has(20003), 'has horses in 20003');
  assert.ok(scenes.has(20009), 'has horses in 20009');

  const entities = new Map();
  const world = { add: e => entities.set(e.id, e), remove: e => entities.delete(e.id) };
  const ws = { ready: true, role: { id: 100, scene: 20003, x: 58, y: 58, mounts: { list: [], maxSlot: 3 } } };
  const m = createMounts({
    send: () => {},
    save: () => {},
    speed: () => 150,
    onChange: () => {},
    world,
    now: () => 0,
    wildDefinitions: wildMounts
  });

  // Login in scene 20003 -> spawns scene 20003 wild horses
  m.login(ws);
  const spawned20003 = [...entities.values()].filter(e => e.scene === 20003);
  assert.ok(spawned20003.length >= 2, 'spawns wild horses in scene 20003');
});
