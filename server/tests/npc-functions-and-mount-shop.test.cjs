const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Writer } = require('../src/network/codec.cjs');
const tasksFactory = require('../src/gameplay/tasks.cjs');
const inventoryFactory = require('../src/gameplay/inventory.cjs');
const mountsFactory = require('../src/gameplay/mounts.cjs');

test('NPC functions (Cường Hóa, Ghép, Đá Quý, Tẩy Điểm, Thú Cưỡi) return appropriate menu options', () => {
  const npcs = [
    { id: 1709, nickname: 'Cường Hóa', name: 'Phạm Xảo Tượng', x: 39, y: 105, sceneId: 20002 },
    { id: 1708, nickname: 'Ghép', name: 'Lôi Đại Thiết', x: 26, y: 97, sceneId: 20002 },
    { id: 1731, nickname: 'Đá Quý', name: 'Hòa Trác', x: 21, y: 100, sceneId: 20002 },
    { id: 1655, nickname: 'Tẩy Điểm', name: 'Thần Y', x: 81, y: 36, sceneId: 20002 },
    { id: 1647, nickname: 'Thú Cưỡi', name: 'Mã Lực', x: 15, y: 103, sceneId: 20002, shop: '30401' },
    { id: 1080, nickname: 'Thủ Khố', name: 'Lý Thủ Tài', x: 50, y: 50, sceneId: 20002 }
  ];

  const packets = [];
  const scenes = new Map([[20002, { npcs }]]);
  const tasks = tasksFactory({
    definitions: [],
    send: (_, id, fn) => {
      const w = new Writer();
      fn(w);
      packets.push({ id, b: w.bytes() });
    },
    save: () => {},
    scenes,
    reward: () => {},
    onChange: () => {},
    inventory: { grant: () => false, snapshot: () => {} }
  });

  function talk(npcId, x, y) {
    packets.length = 0;
    const ws = { ready: true, role: { scene: 20002, x, y } };
    const b = Buffer.alloc(4);
    b.writeInt32BE(npcId);
    tasks.handle(ws, 300, b);
    const p320 = packets.find(p => p.id === 320);
    assert.ok(p320, `Packet 320 sent for NPC ${npcId}`);
    
    // Decode Packet 320:
    // i32(npcId) . i32(icon) . i32(shopType) . u8(funcsCount) . [i32(id), str(name), u8(kind)]...
    let off = 0;
    const id = p320.b.readInt32BE(off); off += 4;
    const icon = p320.b.readInt32BE(off); off += 4;
    const shopType = p320.b.readInt32BE(off); off += 4;
    const funcsCount = p320.b.readUInt8(off); off += 1;
    const funcs = [];
    for (let i = 0; i < funcsCount; i++) {
      const fid = p320.b.readInt32BE(off); off += 4;
      const strLen = p320.b.readUInt16BE(off); off += 2;
      const name = p320.b.toString('utf8', off, off + strLen); off += strLen;
      const kind = p320.b.readUInt8(off); off += 1;
      funcs.push({ id: fid, name, kind });
    }
    return { id, icon, shopType, funcs };
  }

  // Phạm Xảo Tượng: Forge (6), Refine (23)
  const px = talk(1709, 39, 105);
  assert.equal(px.funcs.length, 2);
  assert.equal(px.funcs[0].id, 6);
  assert.equal(px.funcs[1].id, 23);

  // Lôi Đại Thiết: Synth (5)
  const ldt = talk(1708, 26, 97);
  assert.equal(ldt.funcs.length, 1);
  assert.equal(ldt.funcs[0].id, 5);

  // Hòa Trác: Gem (19)
  const ht = talk(1731, 21, 100);
  assert.equal(ht.funcs.length, 1);
  assert.equal(ht.funcs[0].id, 19);

  // Thần Y: Attr reset (15)
  const ty = talk(1655, 81, 36);
  assert.equal(ty.funcs.length, 1);
  assert.equal(ty.funcs[0].id, 15);

  // Mã Lực: Shop (1, kind 1) and Mount UI (35, kind 0)
  const ml = talk(1647, 15, 103);
  assert.equal(ml.shopType, 6);
  assert.equal(ml.funcs.length, 2);
  assert.equal(ml.funcs[0].id, 1);
  assert.equal(ml.funcs[0].kind, 1);
  assert.equal(ml.funcs[1].id, 35);
  assert.equal(ml.funcs[1].kind, 0);

  // Lý Thủ Tài: Depot (8)
  const ltt = talk(1080, 50, 50);
  assert.equal(ltt.funcs.length, 1);
  assert.equal(ltt.funcs[0].id, 8);
});

test('Mã Lực mount shop sells canonical goods without local placeholders', () => {
  const ws = { role: { scene: 20002, x: 15, y: 103, copper: 100000, inventory: { slots: [] } } };
  const packets = [];
  const inv = inventoryFactory({
    send: (_, id, fn) => {
      const w = new Writer();
      fn(w);
      packets.push({ id, b: w.bytes() });
    },
    save: () => {},
    self: () => {},
    sheet: () => {}
  });

  inv.init(ws.role);
  // Open shop with Mã Lực (1647)
  const b = Buffer.alloc(4);
  b.writeInt32BE(1647);
  inv.handle(ws, 266, b);

  const p246 = packets.find(p => p.id === 246);
  assert.ok(p246, 'Packet 246 sent');
  let off = 0;
  const npcId = p246.b.readInt32BE(off); off += 4;
  const type = p246.b.readUInt8(off); off += 1;
  const goodsCount = p246.b.readUInt16BE(off); off += 2;
  assert.equal(npcId, 1647);
  assert.equal(type, 6);
  assert.ok(goodsCount >= 10, 'Sells at least 10 canonical mount goods');

  const goods = [];
  for (let i = 0; i < goodsCount; i++) {
    const id = p246.b.readInt32BE(off); off += 4;
    const price = p246.b.readInt32BE(off); off += 4;
    goods.push({ id, price });
  }

  // Canonical items must exist: 30401 (Cỏ Khô), 30402 (Sữa Ngựa), 121101, 122101, 123101, 124101
  const itemIds = goods.map(g => g.id);
  assert.ok(itemIds.includes(30401), 'Includes Cỏ Khô 30401');
  assert.ok(itemIds.includes(30402), 'Includes Sữa Ngựa 30402');
  assert.ok(itemIds.includes(121101), 'Includes Sinh Bì Yên 121101');
  assert.ok(itemIds.includes(122101), 'Includes Dây Thừng 122101');
  assert.ok(itemIds.includes(123101), 'Includes Mộc Đăng 123101');
  assert.ok(itemIds.includes(124101), 'Includes Sinh Thiết Đề 124101');

  // Verify none have "(local)" name in item definitions
  for (const gid of [30401, 30402, 121101, 122101, 123101, 124101]) {
    const def = inventoryFactory.itemDefinitions.find(d => d.id === gid);
    assert.ok(def, `Definition exists for ${gid}`);
    assert.ok(!def.name.includes('(local)'), `Name does not contain (local): ${def.name}`);
    assert.notEqual(def.icon, 4003, `Icon is not fallback silhouette 4003: icon is ${def.icon}`);
  }

  // Buy 1 Cỏ Khô (30401)
  const buyBuf = Buffer.alloc(12);
  buyBuf.writeInt32BE(1647, 0);
  buyBuf.writeInt32BE(30401, 4);
  buyBuf.writeInt32BE(1, 8);
  inv.handle(ws, 267, buyBuf);

  const bought = ws.role.inventory.slots.find(it => it.id === 30401);
  assert.ok(bought, 'Cỏ Khô purchased into bag');
  assert.equal(bought.count, 1);
});

test('Feeding mount with canonical Cỏ Khô 30401 grants mount EXP', () => {
  const ws = {
    role: {
      scene: 20002, x: 15, y: 103,
      mounts: {
        list: [{ id: 1, horseId: 12111, grade: 1, exp: 0, apt: [100, 100, 100, 100], gear: [] }],
        rideId: 1, fightId: 0
      }
    }
  };
  const mounts = mountsFactory({
    send: () => {},
    save: () => {},
    onChange: () => {},
    inventory: { snapshot: () => {} }
  });

  const item = { id: 30401, count: 2 };
  const ok = mounts.use(ws, item);
  assert.ok(ok, 'use() returned true');
  assert.equal(item.count, 1, 'Consumes 1 Cỏ Khô');
  assert.ok(ws.role.mounts.list[0].exp > 0, 'Mount gained EXP');
});
