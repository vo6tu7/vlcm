const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');

const { World } = require('../src/world/world.cjs');
const { Grid } = require('../src/map/collision.cjs');
const { Writer } = require('../src/network/codec.cjs');
const createMounts = require('../src/gameplay/mounts.cjs');
const questDrops = require('../src/gameplay/quest-drops.cjs');
const monsters = require('../src/gameplay/monsters.cjs');
const tasks = require('../data/tasks.json');

test('horse capture distance allows Chebyshev <= 6 and rejects > 6', () => {
  let now = 0;
  const entities = new Map();
  const world = { add: e => entities.set(e.id, e), remove: e => entities.delete(e.id) };
  const ws = { ready: true, role: { id: 100, scene: 20030, x: 10, y: 10, mounts: { list: [], maxSlot: 3 } } };
  const m = createMounts({
    send: () => {},
    save: () => {},
    speed: () => 150,
    onChange: () => {},
    world,
    now: () => now,
    wildDefinitions: [{ entityId: 600001, scene: 20030, cfgId: 12111, horseId: 12111, x: 15, y: 15, taskId: 100 }]
  });
  m.login(ws);

  // Distance is 5 (15-10) -> <= 6: valid
  m.handle(ws, 354, new Writer().u32(600001).bytes());
  assert.ok(ws.mountCapture, 'distance 5 is within <= 6 Chebyshev limit');

  // Cancel capture
  delete ws.mountCapture;

  // Move role to x: 2, distance becomes 13 -> rejects
  ws.role.x = 2;
  m.handle(ws, 354, new Writer().u32(600001).bytes());
  assert.equal(ws.mountCapture, undefined, 'distance > 6 is rejected');
});

test('quest drops include task 16227 (Bảo Lam Quán) and 17843 (Hàn Ngọc Sàng)', () => {
  const role16227 = { scene: 20013, tasks: { active: { 16227: {} } }, inventory: { slots: [] } };
  const drops1 = questDrops.dropFor(role16227, { cfgId: 1700, scene: 20013 }, tasks);
  assert.equal(drops1.length, 1);
  assert.equal(drops1[0].item, 20213);

  const role17843 = { scene: 20018, tasks: { active: { 17843: {} } }, inventory: { slots: [] } };
  const drops2 = questDrops.dropFor(role17843, { cfgId: 1800, scene: 20018 }, tasks);
  assert.equal(drops2.length, 1);
  assert.equal(drops2[0].item, 20025);
});

test('Chùy Lam 3004 and Chùy Lục 3005 are available in shop for purchasing', () => {
  const createInv = require('../src/gameplay/inventory.cjs');
  const packets = [];
  const ws = {
    role: {
      scene: 20002,
      x: 97,
      y: 30,
      copper: 10000,
      inventory: { slots: [] },
      wallet: { gold: 0, tpoint: 0 }
    }
  };
  const inv = createInv({
    send: (p, id, fn) => {
      const w = new Writer();
      fn(w);
      packets.push({ id, b: w.bytes() });
    },
    save: () => {},
    self: () => {},
    sheet: () => {}
  });
  inv.init(ws.role);

  // Open shop 266: NPC 1739 (Chủ Tiệm Tạp Hóa in 20002)
  inv.handle(ws, 266, new Writer().i32(1739).bytes());
  const shopPacket = packets.find(p => p.id === 246);
  assert.ok(shopPacket, 'received shop stock packet 246');

  // Verify 3004 is offered
  const count = shopPacket.b.readUInt16BE(5);
  const items = [];
  for (let i = 0; i < count; i++) {
    items.push({ id: shopPacket.b.readInt32BE(7 + i * 8), price: shopPacket.b.readInt32BE(11 + i * 8) });
  }
  const item3004 = items.find(it => it.id === 3004);
  const item3005 = items.find(it => it.id === 3005);
  assert.ok(item3004 && item3004.price === 500, 'item 3004 offered at 500 copper');
  assert.ok(item3005 && item3005.price === 1000, 'item 3005 offered at 1000 copper');

  // Buy 1 of 3004: packet 267 = npcId(1739) + itemId(3004) + count(1)
  inv.handle(ws, 267, new Writer().i32(1739).i32(3004).i32(1).bytes());
  assert.equal(ws.role.copper, 9500); // 10000 - 500
  const bought = ws.role.inventory.slots.find(s => s.id === 3004);
  assert.ok(bought && bought.count === 1, 'item 3004 granted to inventory');
});

test('all missing quest monster objectives have spawns on walkable tiles', () => {
  const collision = new Map();
  function getGrid(sc) {
    if (!collision.has(sc)) {
      try {
        const buf = fs.readFileSync('resolved-data/map/' + sc + '.vmap');
        collision.set(sc, new Grid(buf));
      } catch {
        try {
          const sceneDef = require('../../resolved-data/scene/' + sc + '.json');
          const buf = fs.readFileSync('resolved-data/map/' + (sceneDef.pathName || sc) + '.vmap');
          collision.set(sc, new Grid(buf));
        } catch {
          collision.set(sc, null);
        }
      }
    }
    return collision.get(sc);
  }

  let missing = 0;
  for (const t of tasks) {
    for (const obj of (t.objectives || [])) {
      if (obj.kind === 1) {
        // Scene 20028 is safe interior with on-demand quest spawn for task 12100
        if (obj.sceneId === 20028) continue;
        const g = getGrid(obj.sceneId);
        if (!g) { missing++; continue; }
        const sp = monsters.spawns(obj.sceneId, g);
        const match = sp.find(m => m.cfgId === obj.id);
        if (!match) {
          missing++;
        } else {
          assert.equal(g.solid(match.x, match.y), false, `monster ${match.name} at (${match.x},${match.y}) must be walkable`);
        }
      }
    }
  }
  assert.equal(missing, 0, 'all quest monsters must be spawned in their scenes');
});
