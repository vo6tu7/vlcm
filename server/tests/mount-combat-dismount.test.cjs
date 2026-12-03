const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { Writer } = require('../src/network/codec.cjs');
const { World } = require('../src/world/world.cjs');

test('attacking monsters automatically dismounts the player and broadcasts unmounted appearance', () => {
  const packets = [];
  const world = new World({ enter: () => {}, leave: () => {} });
  const ws = {
    ready: true,
    role: {
      id: 100001,
      level: 20,
      scene: 20001,
      x: 91,
      y: 93,
      combat: { hp: 500, mp: 200, cooldowns: {} },
      known: { 50000: { level: 1 } },
      mounts: {
        list: [{ id: 1, horseId: 12101, grade: 1, quality: 1, pots: [0,0,0,0], potMax: [100,100,100,100], extra: [0,0,0,0], skills: [], statBase: { useLevel: 1, cost: 0 }, exp: 0 }],
        rideId: 1,
        maxSlot: 3,
        fightId: 0
      }
    }
  };

  const game = require('../src/gameplay/gameplay.cjs')({
    send: (peer, id, fn) => {
      const w = new Writer();
      fn(w);
      packets.push({ peer, id, bytes: w.bytes() });
    },
    clients: new Set([ws]),
    world,
    save: () => {}
  });

  try {
    game.init(ws.role);
    game.dummy(ws);
    ws.entity = { id: ws.role.id, scene: ws.role.scene, x: ws.role.x, y: ws.role.y, peer: ws, visible: new Set(), write: () => {} };
    world.add(ws.entity);

    // Verify initial mounted state
    assert.equal(ws.role.mounts.rideId, 1, 'role should initially be riding mount 1');

    // Attack training dummy (id: 500001 at 91, 94) with basic attack (packet 6)
    const attackPacket = new Writer().u32(500001).bytes();
    game.handle(ws, 6, attackPacket);

    // Assert player was dismounted on attack
    assert.equal(ws.role.mounts.rideId, 0, 'role must dismount when attacking a monster');

    // Check packet 361 (mount state: rideId = 0) was sent
    const p361 = packets.find(p => p.id === 361 && p.bytes.readInt32BE(0) === 0);
    assert.ok(p361, 'server must send packet 361 with rideId = 0');

    // Check packet 116 (appearance) was sent without mount (kind: 2)
    const p116Packets = packets.filter(p => p.id === 116);
    assert.ok(p116Packets.length > 0, 'server must send packet 116 appearance update');
    const last116 = p116Packets[p116Packets.length - 1];
    // In packet 116: u32(roleId) + u8(look.length) + entries
    const numLooks = last116.bytes.readUInt8(4);
    let hasMountLook = false;
    let offset = 5;
    for (let i = 0; i < numLooks; i++) {
      const kind = last116.bytes.readUInt8(offset);
      offset += 5; // u8 kind + i32 avatar
      if (kind === 2) hasMountLook = true;
    }
    assert.equal(hasMountLook, false, 'packet 116 must not contain mount look when dismounted');

    // Test dying also dismounts if mounted
    ws.role.mounts.rideId = 1;
    game.monsterHurt(ws, { id: 500001, type: 2, level: 100 });
    assert.equal(ws.role.mounts.rideId, 0, 'role must dismount on death');
  } finally {
    game.effects.close();
    game.jump.close();
  }
});

test('client main.js auto-mount route threshold LX is set to 2 tiles for quest navigation', () => {
  const content = fs.readFileSync('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/main.js', 'utf8');
  assert.ok(content.includes('LX=0x2,'), 'main.js must set LX threshold to 0x2');
  assert.equal(content.includes('LX=0x28,'), false, 'main.js must not retain old 40-tile LX=0x28 threshold');
});
