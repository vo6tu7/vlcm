const { test } = require('node:test');
const assert = require('node:assert/strict');
const createTasks = require('../src/gameplay/tasks.cjs');
const createTitles = require('../src/gameplay/titles.cjs');
const { Writer } = require('../src/network/codec.cjs');

test('Task chain continuity: Main quest 6800 unlocks at level 17 when premise 6700 is completed', () => {
  const npc1130 = { id: 1130, name: 'Lão Ăn Mày', sceneId: 20003, sceneName: 'Đại Thắng Quan', x: 93, y: 31 };
  const npc1170 = { id: 1170, name: 'Triệu Chí Kính', sceneId: 20003, sceneName: 'Đại Thắng Quan', x: 122, y: 12 };
  const task6700 = {
    id: 6700,
    type: 1,
    name: 'Con Đường Rèn Luyện',
    level: 10,
    acceptNpc: npc1130,
    endNpc: npc1130,
    objectives: [],
    rewards: [],
    exp: 500,
    copper: 0
  };
  const task6800 = {
    id: 6800,
    type: 1,
    name: 'Lời Đàm Tiếu',
    level: 20, // Configured level is 20, but player is 17
    premise: 6700,
    acceptNpc: npc1130,
    endNpc: npc1170,
    objectives: [{ kind: 2, id: 1170, need: 1 }],
    rewards: [],
    exp: 1200,
    copper: 0
  };
  const sideTask = {
    id: 9999,
    type: 2,
    name: 'Nhiệm vụ phụ',
    level: 20,
    acceptNpc: npc1130,
    endNpc: npc1130,
    objectives: [],
    rewards: [],
    exp: 100,
    copper: 0
  };

  const packets = [];
  const role = {
    id: 100005,
    name: 'OGC',
    level: 17,
    party: 1,
    scene: 20003,
    x: 93,
    y: 31,
    copper: 5000,
    tasks: { active: {}, completed: { 6700: Date.now() } }
  };

  const tasks = createTasks({
    definitions: [task6700, task6800, sideTask],
    send: (ws, id, fn) => {
      const w = new Writer();
      fn(w);
      packets.push({ id, b: w.bytes() });
    },
    save: () => {},
    scenes: new Map([[20003, { npcs: [npc1130, npc1170] }]]),
    reward: () => {},
    onChange: () => {},
    inventory: { grant: () => true, snapshot: () => {} }
  });

  const ws = { ready: true, role };
  tasks.sync(ws);

  // Side task (type 2, lvl 20) should NOT be available
  // Task 6800 (type 1, premise 6700 completed) MUST be available
  const infoPackets = packets.filter(p => p.id === 321);
  const taskIdsSent = infoPackets.map(p => p.b.readInt32BE(0));
  assert.ok(taskIdsSent.includes(6800), 'Task 6800 should be offered to player');
  assert.ok(!taskIdsSent.includes(9999), 'Side task 9999 should not be offered due to level requirement');

  // NPC 1130 (Lão Ăn Mày) should receive quest exclamation mark
  const markPacket = packets.find(p => p.id === 323);
  assert.ok(markPacket, 'Marks packet 323 should be sent');
  const markCount = markPacket.b.readUInt16BE(0);
  let hasNpc1130Mark = false;
  let offset = 2;
  for (let i = 0; i < markCount; i++) {
    const npcId = markPacket.b.readInt32BE(offset);
    const mark = markPacket.b.readUInt8(offset + 4);
    if (npcId === 1130 && mark === 1) hasNpc1130Mark = true;
    offset += 5;
  }
  assert.ok(hasNpc1130Mark, 'NPC 1130 should have quest available mark');

  // Player can accept task 6800 from Lão Ăn Mày (NPC 1130)
  const acceptPayload = new Writer().i32(1130).i32(6800).bytes();
  const handled = tasks.handle(ws, 302, acceptPayload);
  assert.ok(handled, 'Task accept handle should succeed');
  assert.ok(role.tasks.active[6800], 'Task 6800 should now be active for player');
});

test('Achievement & Title system: Catalog (570/580), Info (571/581), Claim (573/583), UseTitle (572/587)', () => {
  const packets = [];
  const role = {
    id: 100005,
    name: 'OGC',
    level: 17,
    party: 1,
    scene: 20003,
    x: 93,
    y: 31,
    copper: 10000,
    wallet: { gold: 1000, locked: 0 },
    combat: { hp: 1500 },
    mounts: { list: [{ id: 1, horseId: 1 }] },
    tasks: { active: {}, completed: { 4172: 1, 6600: 1, 6700: 1 } },
    onlineMinutes: 120
  };

  const ws = { ready: true, role };
  const grantedItems = [];
  const inventoryMock = {
    grant: (r, id, count) => {
      grantedItems.push({ id, count });
      return true;
    },
    snapshot: () => {}
  };

  const titles = createTitles({
    send: (targetWs, id, fn) => {
      const w = new Writer();
      fn(w);
      packets.push({ id, b: w.bytes() });
    },
    roles: () => [role],
    clients: [ws],
    save: () => {},
    inventory: inventoryMock,
    stats: r => ({ hp: 1968 + (r.achievements?.points || 0) }),
    onChange: () => {}
  });

  // 1. Packet 570: Catalog request with new hash -> receives full catalog (580)
  packets.length = 0;
  titles.handle(ws, 570, Buffer.alloc(4)); // hash 0
  const catPacket = packets.find(p => p.id === 580);
  assert.ok(catPacket, 'Packet 580 should be sent');
  const catHash = catPacket.b.readUInt32BE(0);
  const catFlags = catPacket.b.readUInt8(4);
  assert.equal(catFlags & 2, 2, 'Should have last chunk flag set');
  const achieveCount = catPacket.b.readUInt16BE(5);
  assert.ok(achieveCount > 100, 'Should return all authentic achievements (>100)');

  // 2. Packet 570: Catalog request with cached hash -> receives same flag (580 with same=1)
  packets.length = 0;
  const hashBuf = Buffer.alloc(4);
  hashBuf.writeUInt32BE(catHash, 0);
  titles.handle(ws, 570, hashBuf);
  const catSamePacket = packets.find(p => p.id === 580);
  assert.ok(catSamePacket, 'Packet 580 should be sent for cached hash');
  assert.equal(catSamePacket.b.readUInt8(4) & 1, 1, 'Should set same flag');

  // 3. Packet 571: Info request -> receives info (581) with progress & completed achievements
  packets.length = 0;
  titles.handle(ws, 571, Buffer.alloc(0));
  const infoPacket = packets.find(p => p.id === 581);
  assert.ok(infoPacket, 'Packet 581 should be sent');
  const points = infoPacket.b.readInt32BE(0);
  const maxPoints = infoPacket.b.readInt32BE(4);
  assert.equal(points, 0, 'Initial points should be 0 before claim');
  assert.ok(maxPoints > 5000, 'Max points should reflect authentic total');

  // Done list offset (4 + 4 + 4 + 8 = 20)
  const doneCount = infoPacket.b.readUInt16BE(20);
  assert.ok(doneCount >= 5, 'Should have multiple completed achievements (level 10, online time, mount, etc.)');

  // 4. Packet 573: Claim achievement reward (e.g. achieve 3001: Level 10 Sơ Nhập Giang Hồ)
  packets.length = 0;
  const claimBuf = Buffer.alloc(4);
  claimBuf.writeInt32BE(3001, 0);
  titles.handle(ws, 573, claimBuf);
  const claimPacket = packets.find(p => p.id === 583);
  assert.ok(claimPacket, 'Packet 583 should be sent');
  assert.equal(claimPacket.b.readInt32BE(0), 3001);
  assert.equal(claimPacket.b.readUInt8(4), 1, 'Claim should succeed');
  assert.ok(role.achievements.points > 0, 'Achievement points should increase');
  assert.ok(role.wallet.locked > 0, 'Locked Tpoint should be rewarded');
  assert.equal(role.combat.hp, 1500 + role.achievements.points, 'Combat HP should increase by reward points');
  const walletPacket = packets.find(p => p.id === 850);
  assert.ok(walletPacket, 'Packet 850 (Wallet) should be sent to update Tpoint locked in Bag');

  // Reject double claim
  packets.length = 0;
  titles.handle(ws, 573, claimBuf);
  const doubleClaimPacket = packets.find(p => p.id === 583);
  assert.equal(doubleClaimPacket.b.readUInt8(4), 0, 'Double claim should fail');

  // 5. Packet 572: UseTitle (equip title 3001: "Sơ Nhập Giang Hồ")
  packets.length = 0;
  const useTitleBuf = Buffer.alloc(4);
  useTitleBuf.writeInt32BE(3001, 0);
  titles.handle(ws, 572, useTitleBuf);
  assert.equal(role.achieveTitle, 3001, 'Equipped title should be 3001');
  assert.equal(role.achieveTitleText, 'Sơ Nhập Giang Hồ', 'Title text should be set');

  const headPacket = packets.find(p => p.id === 587);
  assert.ok(headPacket, 'Head titles (587) should be broadcasted');
  // Check that headPacket contains achieve title ID 3001 and text
  const headAchieveId = headPacket.b.readInt32BE(6);
  assert.equal(headAchieveId, 3001, 'HeadTitles achieve ID should match equipped title');

  // 6. Packet 572: Hide title (titleId 0)
  packets.length = 0;
  const hideBuf = Buffer.alloc(4);
  hideBuf.writeInt32BE(0, 0);
  titles.handle(ws, 572, hideBuf);
  assert.equal(role.achieveTitle, 0, 'Equipped title should now be 0');
  assert.equal(role.achieveTitleText, '', 'Title text should be cleared');
  const headHidePacket = packets.find(p => p.id === 587);
  assert.equal(headHidePacket.b.readInt32BE(6), 0, 'HeadTitles achieve ID should now be 0');
});

test('Achievement rewards: Locked Tpoint in bag and +1 HP per achievement point rule', () => {
  const createGameplay = require('../src/gameplay/gameplay.cjs');
  const packets = [];
  const role = {
    id: 100005,
    name: 'OGC',
    level: 17,
    points: [0, 0, 0, 0],
    copper: 10000,
    wallet: { gold: 999, locked: 0 },
    tpoint: 18, // Legacy field before fix
    onlineMinutes: 120, // Earn 1031 explicitly; missing online time is no longer fabricated.
    achievements: { points: 18, done: { 2021: true }, claimed: {}, progress: {} },
    combat: { hp: 1000, buffs: {} },
    inventory: { slots: [], pages: 1 },
    mounts: { list: [] }
  };

  const ws = { ready: true, role };
  const titles = createTitles({
    send: (targetWs, id, fn) => {
      const w = new Writer();
      fn(w);
      packets.push({ id, b: w.bytes() });
    },
    roles: () => [role],
    clients: [ws],
    save: () => {},
    inventory: { grant: () => true, snapshot: () => {} }
  });

  // Test migration on ready(ws)
  titles.ready(ws);
  assert.equal(role.wallet.locked, 18, 'Legacy tpoint should be migrated to wallet.locked');
  assert.equal(role.tpoint, undefined, 'Legacy tpoint field should be deleted');
  const walletPacket = packets.find(p => p.id === 850);
  assert.ok(walletPacket, 'Packet 850 should be pushed on ready');
  assert.equal(walletPacket.b.readDoubleBE(8), 18, 'Wallet packet should report 18 locked Tpoint');
  const p582 = packets.find(p => p.id === 582);
  assert.ok(p582, 'Packet 582 (E.Done congratulations popup) should be pushed on ready');
  assert.equal(p582.b.readInt32BE(0), 1031, 'Achievement 1031 should be triggered');
  assert.equal(p582.b.readUInt8(4), 1, 'Flags should indicate pending claim');

  // Test stats HP calculation: 1 achievement point = 1 HP
  const gameplay = createGameplay({
    send: () => {},
    clients: [ws],
    save: () => {},
    world: { observers: () => [] },
    collision: { maps: new Map() },
    scenes: new Map(),
    roles: () => [role],
    transfer: () => true
  });

  const hpWith18 = gameplay.stats(role).hp;
  role.achievements.points = 20;
  const hpWith20 = gameplay.stats(role).hp;
  assert.equal(hpWith20 - hpWith18, 2, 'Each achievement point must grant exactly +1 Max HP');
});
