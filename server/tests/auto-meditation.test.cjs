const { test } = require('node:test');
const assert = require('node:assert/strict');
const createMeditation = require('../src/gameplay/meditation.cjs');
const appearance = require('../src/gameplay/appearance.cjs');

test('meditation appearance: slot 7 has cyan aura 10117 and suppresses mount slot 2', () => {
  const role = {
    id: 100,
    mounts: {
      maxSlot: 3,
      rideId: 1,
      list: [{ id: 1, horseId: 12111, grade: 1, quality: 1, pots: [0, 0, 0, 0], potMax: [10, 10, 10, 10], extra: [0, 0, 0, 0], skills: [] }]
    },
    meditating: false,
  };

  // When not meditating, mount slot 2 is present, slot 7 is absent
  const unmeditated = appearance.entries(role);
  assert.ok(unmeditated.some(e => e.kind === 2), 'mount slot 2 should be present when ridden and not meditating');
  assert.ok(!unmeditated.some(e => e.kind === 7), 'slot 7 should not be present when not meditating');

  // When meditating, slot 7 has avatar 10117 (eid10117 cyan aura) and mount slot 2 is suppressed
  role.meditating = true;
  const meditated = appearance.entries(role);
  assert.ok(!meditated.some(e => e.kind === 2), 'mount slot 2 must be suppressed when meditating');
  const sitSlot = meditated.find(e => e.kind === 7);
  assert.ok(sitSlot, 'slot 7 must be present when meditating');
  assert.equal(sitSlot.avatar, 10117, 'slot 7 avatar must be 10117 for original cyan swirl aura');
});

test('auto-meditation: starts when player is idle >= 15s and dismounts if mounted', () => {
  const sent = [];
  let stoppedAuto = 0;
  const role = {
    id: 101,
    level: 20,
    mounts: { maxSlot: 3, rideId: 1, list: [{ id: 1, horseId: 12111 }] },
    meditating: false,
  };
  const ws = {
    ready: true,
    entity: { id: 101 },
    role,
    lastActionTime: Date.now() - 16000, // 16s idle
  };

  const mounts = {
    handle: (targetWs, id) => {
      if (id === 352) targetWs.role.mounts.rideId = 0;
      return true;
    }
  };

  const meditation = createMeditation({
    send: (peer, id, fn) => sent.push({ peer, id }),
    world: { observers: () => [] },
    auto: { stop: () => { stoppedAuto++; }, isRunning: () => false },
    allowed: () => true,
    notice: (peer, text) => sent.push({ peer, id: 112, text }),
    mounts,
  });

  // Tick should trigger auto-meditation
  meditation.tick(ws);
  assert.equal(ws.role.meditating, true, 'character should enter meditation after 15s idle');
  assert.equal(ws.role.mounts.rideId, 0, 'character must dismount upon auto-meditating');
  assert.ok(sent.some(p => p.id === 116), 'must broadcast appearance update (116)');
});

test('auto-meditation: does not trigger if idle time < 15s or auto-bot is running', () => {
  const role = { id: 102, meditating: false };
  const ws = {
    ready: true,
    entity: { id: 102 },
    role,
    lastActionTime: Date.now() - 5000, // only 5s idle
  };

  const meditation = createMeditation({
    send: () => {},
    world: { observers: () => [] },
    auto: { stop: () => {}, isRunning: () => false },
    allowed: () => true,
    notice: () => {},
  });

  meditation.tick(ws);
  assert.equal(ws.role.meditating, false, 'should not meditate before 15s');

  // Even if idle >= 15s, if auto-bot is running, must NOT meditate
  ws.lastActionTime = Date.now() - 20000;
  const meditationWithAuto = createMeditation({
    send: () => {},
    world: { observers: () => [] },
    auto: { stop: () => {}, isRunning: () => true }, // auto-bot is running
    allowed: () => true,
    notice: () => {},
  });
  meditationWithAuto.tick(ws);
  assert.equal(ws.role.meditating, false, 'should not meditate while auto bot is running');
});

test('interruptions: action immediately cancels meditation', () => {
  const role = { id: 103, meditating: true };
  const ws = {
    ready: true,
    entity: { id: 103 },
    role,
    lastActionTime: Date.now() - 5000,
  };

  const meditation = createMeditation({
    send: () => {},
    world: { observers: () => [] },
    auto: { stop: () => {}, isRunning: () => false },
    allowed: () => true,
    notice: () => {},
  });

  meditation.recordAction(ws);
  assert.equal(ws.role.meditating, undefined, 'recordAction must cancel meditation');
});

test('periodic rewards: awards EXP and Zhenqi every 5s while meditating, doubled during X2 event', () => {
  const sent = [];
  const notices = [];
  const role = {
    id: 104,
    level: 30,
    exp: 0,
    zhenqi: { now: 500, max: 10000 },
    meditating: true,
    meditateTick: Date.now() - 6000, // 6s since last tick
  };
  const ws = {
    ready: true,
    entity: { id: 104 },
    role,
    lastActionTime: Date.now(),
  };

  let x2State = 0;
  const activity = {
    getX2Status: () => ({ state: x2State })
  };

  const reward = (r, exp) => { r.exp += exp; return 0; };

  const meditation = createMeditation({
    send: (peer, id) => sent.push({ peer, id }),
    world: { observers: () => [] },
    auto: { stop: () => {}, isRunning: () => false },
    allowed: () => true,
    notice: (peer, text) => notices.push(text),
    activity,
    reward,
    sheet: () => {},
    self: () => {},
    resources: () => {},
    save: () => {},
  });

  // Normal tick
  meditation.tick(ws);
  assert.equal(role.exp, 30 * 20, 'should grant normal level * 20 EXP');
  assert.equal(role.zhenqi.now, 500 + (10 + 30 * 2), 'should grant normal zhenqi');
  assert.ok(sent.some(p => p.id === 751), 'must send Zhenqi packet 751');

  // With X2 active
  x2State = 1;
  role.meditateTick = Date.now() - 6000;
  const prevExp = role.exp;
  const prevZhenqi = role.zhenqi.now;
  meditation.tick(ws);
  assert.equal(role.exp - prevExp, (30 * 20) * 2, 'should double EXP during X2');
  assert.equal(role.zhenqi.now - prevZhenqi, (10 + 30 * 2) * 2, 'should double Zhenqi during X2');
});

test('auto-meditation: passive keepalive packets (10003 pong, 40301 heartbeat) do not reset idle timer', () => {
  const role = { id: 105, level: 10, mounts: { rideId: 1, list: [{ id: 1, horseId: 12111 }] }, meditating: false };
  const ws = {
    ready: true,
    entity: { id: 105 },
    role,
    lastActionTime: Date.now() - 14000, // 14s idle
  };

  const createGameplay = require('../src/gameplay/gameplay.cjs');
  const mounts = {
    handle: (targetWs, id) => {
      if (id === 352) targetWs.role.mounts.rideId = 0;
      return true;
    }
  };
  const sent = [];
  const gameplay = createGameplay({
    send: (peer, id) => sent.push({ peer, id }),
    clients: new Set([ws]),
    save: () => {},
    world: { observers: () => [] },
    roles: () => [role],
  });

  // Client responds with Pong 10003 or sends Heartbeat 40301
  const prevTime = ws.lastActionTime;
  gameplay.handle(ws, 10003, Buffer.alloc(0));
  assert.equal(ws.lastActionTime, prevTime, 'packet 10003 must not reset lastActionTime');

  gameplay.handle(ws, 40301, Buffer.alloc(0));
  assert.equal(ws.lastActionTime, prevTime, 'packet 40301 must not reset lastActionTime');

  // After 1 more second (15s total), tick triggers auto-meditation
  ws.lastActionTime = Date.now() - 15500;
  gameplay.tick(ws);
  assert.equal(role.meditating, true, 'auto-meditation must start after 15s idle despite keepalives');
  assert.equal(role.mounts.rideId, 0, 'mount must dismount');
});
