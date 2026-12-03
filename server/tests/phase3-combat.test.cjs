const { test } = require('node:test');
const assert = require('node:assert/strict');
const { World } = require('../src/world/world.cjs');
const { Writer, Reader } = require('../src/network/codec.cjs');
const { spawns } = require('../src/gameplay/monsters.cjs');
const { CollisionMaps } = require('../src/map/collision.cjs');
const fs = require('node:fs');

function setupTestGame() {
  const packets = [];
  const world = new World({ enter: () => {}, leave: () => {} });
  const ws = {
    ready: true,
    readyState: 1,
    role: {
      id: 100001,
      name: 'HiệpKháchOGC',
      party: 1,
      head: 10,
      level: 50,
      scene: 20001,
      x: 90,
      y: 94,
      known: {
        50000: { level: 1, slot: 2 },
        51011: { level: 50, slot: 1 },
        51012: { level: 50, slot: 3 },
        51013: { level: 50, slot: 4 },
        52006: { level: 10, slot: 5 },
        52007: { level: 10, slot: 6 },
        53008: { level: 50 },
        53010: { level: 50 },
        53012: { level: 50 }
      },
      combat: { hp: 1000, mp: 1000, cooldowns: {}, castUntil: 0, buffs: {} }
    }
  };

  const peer2 = {
    ready: true,
    readyState: 1,
    role: {
      id: 100002,
      name: 'ĐồngĐội',
      party: 1,
      head: 11,
      level: 50,
      scene: 20001,
      x: 91,
      y: 94,
      known: {},
      combat: { hp: 500, mp: 500, cooldowns: {}, castUntil: 0, buffs: {} }
    }
  };

  const clients = new Set([ws, peer2]);
  const game = require('../src/gameplay/gameplay.cjs')({
    send: (peer, id, fn) => {
      const w = new Writer();
      fn(w);
      packets.push({ peer, id, b: w.bytes() });
    },
    save: () => {},
    world,
    clients
  });

  game.init(ws.role);
  game.init(peer2.role);
  ws.entity = { id: ws.role.id, scene: 20001, x: 90, y: 94, peer: ws };
  peer2.entity = { id: peer2.role.id, scene: 20001, x: 91, y: 94, peer: peer2 };
  world.add(ws.entity);
  world.add(peer2.entity);
  game.dummy(ws);

  return { game, ws, peer2, world, clients, packets };
}

test('Boss defeat triggers World channel announcement and notice popup to all players', () => {
  const { game, ws, peer2, world, packets } = setupTestGame();
  try {
    const bossEntity = { id: 777001, scene: 20001, x: 90, y: 94 };
    world.add(bossEntity);
    const bossMob = {
      id: 777001,
      cfgId: 1380,
      name: 'Vượn Chúa',
      level: 46,
      type: 2,
      hp: 1,
      maxHp: 120667,
      exp: 3625,
      copper: 720,
      entity: bossEntity
    };

    // Kill boss
    packets.length = 0;
    bossMob.hp = 0;

    // Call killed
    game.killed(bossMob, ws.role.id);

    // Verify World Announcement packet 108 received by both ws and peer2
    const p108_ws = packets.filter(p => p.peer === ws && p.id === 108);
    const p108_peer2 = packets.filter(p => p.peer === peer2 && p.id === 108);
    assert.ok(p108_ws.length >= 1, 'ws receives World chat packet 108');
    assert.ok(p108_peer2.length >= 1, 'peer2 receives World chat packet 108');

    // Parse packet 108: u8 channel (1 = world), u32 roleId, str sender, str content
    const buf = p108_ws[0].b;
    assert.equal(buf.readUInt8(0), 1, 'channel is World (1)');
    assert.equal(buf.readUInt32BE(1), 0, 'system sender id is 0');
    const nameLen = buf.readUInt16BE(5);
    const sender = buf.toString('utf8', 7, 7 + nameLen);
    assert.equal(sender, 'Hệ Thống', 'sender name is Hệ Thống');
    const msgLen = buf.readUInt16BE(7 + nameLen);
    const msg = buf.toString('utf8', 9 + nameLen, 9 + nameLen + msgLen);
    assert.ok(msg.includes('HiệpKháchOGC') && msg.includes('Vượn Chúa'), 'content includes hero and boss names');

    // Verify packet 112 notice banner was broadcast
    const p112 = packets.filter(p => p.id === 112 && p.b.toString().includes('Vượn Chúa'));
    assert.ok(p112.length >= 2, 'notice banner sent to all clients');
  } finally {
    game.effects.close();
    game.jump.close();
  }
});

test('Regular monster defeat does not send World chat announcement', () => {
  const { game, ws, world, packets } = setupTestGame();
  try {
    const normalEntity = { id: 777002, scene: 20001, x: 90, y: 94 };
    world.add(normalEntity);
    const normalMob = {
      id: 777002,
      cfgId: 1000,
      name: 'Cáo Trắng',
      level: 2,
      type: 0,
      hp: 1,
      maxHp: 100,
      exp: 65,
      copper: 20,
      entity: normalEntity
    };

    packets.length = 0;
    game.killed(normalMob, ws.role.id);

    const p108 = packets.filter(p => p.id === 108);
    assert.equal(p108.length, 0, 'No World announcement for normal monster');
  } finally {
    game.effects.close();
    game.jump.close();
  }
});

test('Boss deals 2x base damage in combat compared to normal mob', () => {
  const { game, ws } = setupTestGame();
  try {
    const normalMob = { id: 80001, level: 20, type: 0 };
    const bossMob = { id: 80002, level: 20, type: 2 };

    ws.role.combat.hp = 10000;
    game.monsterHurt(ws, normalMob);
    const normalDamage = 10000 - ws.role.combat.hp;

    ws.role.combat.hp = 10000;
    game.monsterHurt(ws, bossMob);
    const bossDamage = 10000 - ws.role.combat.hp;

    // Normal baseDmg = 12 + 20*3 = 72
    // Boss baseDmg = 72 * 2 = 144
    // Damage = baseDmg - def*0.2
    assert.ok(bossDamage > normalDamage, 'Boss damage is significantly higher');
    assert.equal(bossDamage - normalDamage, 72, 'Boss extra damage equals 1x baseDmg (72)');
  } finally {
    game.effects.close();
    game.jump.close();
  }
});

test('Boss models from catalog receive type 2 and scaled rewards', () => {
  const scenes = new Map(fs.readdirSync('resolved-data/scene').map(f => {
    const s = JSON.parse(fs.readFileSync('resolved-data/scene/' + f));
    return [s.id, s];
  }));
  const collision = new CollisionMaps(scenes, 'resolved-data/map');
  const grid = collision.maps.get(20007);
  const rows = spawns(20007, grid);

  const vuonChua = rows.find(r => r.cfgId === 1380);
  assert.ok(vuonChua, 'Vượn Chúa spawns in scene 20007');
  assert.equal(vuonChua.type, 2, 'Vượn Chúa has type 2 (Boss)');
  assert.equal(vuonChua.exp, (35 + 46 * 15) * 5, 'Vượn Chúa EXP is 5x scaled');
  assert.equal(vuonChua.copper, (10 + 46 * 5) * 3, 'Vượn Chúa copper is 3x scaled');

  const baoVuong = rows.find(r => r.cfgId === 1391);
  assert.ok(baoVuong, 'Báo Vương spawns in scene 20007');
  assert.equal(baoVuong.type, 2, 'Báo Vương has type 2 (Boss)');
  assert.equal(baoVuong.exp, (35 + 95 * 15) * 5, 'Báo Vương EXP is 5x scaled');
});

test('Support heal skills restore HP and broadcast overhead packet 110, AoE heal affects party', () => {
  const { game, ws, peer2, packets } = setupTestGame();
  try {
    // 52006: Cách Không Độ Khí (single heal)
    ws.role.combat.hp = 500;
    ws.role.combat.mp = 500;
    ws.role.combat.castUntil = 0;
    ws.role.combat.cooldowns = {};
    packets.length = 0;

    const b1 = Buffer.alloc(8);
    b1.writeInt32BE(52006);
    b1.writeUInt32BE(ws.role.id, 4);
    game.handle(ws, 200, b1);

    assert.ok(ws.role.combat.hp > 500, 'HP increased after 52006');
    const p110_single = packets.filter(p => p.id === 110);
    assert.ok(p110_single.length >= 1, 'Packet 110 overhead broadcasted on 52006');

    // 52007: Từ Hàng Phổ Độ (AoE heal for party)
    ws.role.combat.hp = 500;
    peer2.role.combat.hp = 300;
    ws.role.combat.castUntil = 0;
    ws.role.combat.cooldowns = {};
    packets.length = 0;

    const b2 = Buffer.alloc(8);
    b2.writeInt32BE(52007);
    b2.writeUInt32BE(ws.role.id, 4);
    game.handle(ws, 200, b2);

    assert.ok(ws.role.combat.hp > 500, 'Caster HP increased after 52007');
    assert.ok(peer2.role.combat.hp > 300, 'Party ally HP increased after 52007');
    const p110_aoe = packets.filter(p => p.id === 110);
    assert.ok(p110_aoe.length >= 2, 'Packet 110 broadcasted for both caster and ally');
  } finally {
    game.effects.close();
    game.jump.close();
  }
});

test('Faction attack skills synergize with martial arts passives (knockback, stun, poison)', () => {
  const { game, ws, world } = setupTestGame();
  try {
    const dummyEntity = world.instance(20001).entities.get(500001);

    // Order 1 skill: 51011 procs 53008 (Đại Kim Cang Lực - 2x damage multiplier)
    game.runtime.random = () => 0; // 100% proc chance
    const multiplier = game.runtime.beforeHit(ws.role, dummyEntity, game.byId.get(51011));
    assert.equal(multiplier, 2, 'Order 1 skill procs 2x damage multiplier with 53008');

    // Order 2 skill: 51012 procs 53010 (Điểm Huyệt Tiệt Mạch - stun/immobilization status 1)
    const procAcupoint = require('../src/combat/effects.cjs').acupoint({
      caster: ws.role,
      target: dummyEntity,
      skill: game.byId.get(51012),
      definitions: game.byId,
      random: () => 0
    });
    assert.ok(procAcupoint, 'Order 2 skill procs acupoint');
    assert.equal(procAcupoint.id, 53010, 'Acupoint effect id is 53010');
    assert.equal(procAcupoint.status, 1, 'Status is 1 (immobilization)');

    // Order 3 skill: 51013 procs 53012 (Ngũ Độc Kỳ Kinh - poison DoT stream)
    game.runtime.onHit(ws.role, dummyEntity, game.byId.get(51013));
    assert.ok(game.effects.has(dummyEntity, 53012), 'Order 3 skill inflicts 53012 poison DoT stream');
  } finally {
    game.effects.close();
    game.jump.close();
  }
});
