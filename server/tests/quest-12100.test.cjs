const { test } = require('node:test');
const assert = require('node:assert/strict');
const { World } = require('../src/world/world.cjs');
const { Writer } = require('../src/network/codec.cjs');
const BOSS_ID = 10000000 + 20028 * 1000 + 1;

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const packets = [], entered = [], clients = new Set();
  const world = new World({ enter: (ws, e) => entered.push({ ws, e }), leave: () => {} });
  const scenes = new Map([20016, 20028].map(id => [id, require('../../resolved-data/scene/' + id + '.json')]));
  const game = require('../src/gameplay/gameplay.cjs')({ world, clients, scenes, save: () => {},
    send: (ws, id, fn) => { const w = new Writer(); fn(w); packets.push({ ws, id, body: w.bytes() }); } });
  function add(id, active = false, scene = 20028) {
    const ws = { ready: true, readyState: 1, role: { id, name: 'Quest' + id, level: 50, party: 1,
      scene, x: scene === 20016 ? 54 : 57, y: scene === 20016 ? 20 : 49,
      tasks: { active: active ? { 12100: { counts: [0] } } : {}, completed: { 12000: 1 } } } };
    game.init(ws.role); clients.add(ws);
    ws.entity = { id, peer: ws, scene, x: ws.role.x, y: ws.role.y, write: () => {} };
    world.add(ws.entity); game.dummy(ws);
    return ws;
  }
  function move(ws, scene, x = 57, y = 49) {
    world.remove(ws.entity); Object.assign(ws.role, { scene, x, y });
    Object.assign(ws.entity, { scene, x, y }); world.add(ws.entity); game.dummy(ws);
  }
  const boss = () => world.instances.get(20028)?.entities.get(BOSS_ID);
  const hit = ws => {
    ws.role.combat.castUntil = 0; ws.role.combat.cooldowns = {};
    return game.handle(ws, 6, new Writer().u32(BOSS_ID).bytes());
  };
  const accept = ws => game.handle(ws, 302, new Writer().i32(1370).i32(12100).bytes());
  const close = () => { game.effects.close(); game.jump.close(); };
  return { game, world, packets, entered, add, move, boss, hit, accept, close };
}

test('quest 12100 Bug A: killing the quest target without EXP still advances progress once', t => {
  const s = setup(t);
  try {
    const a = s.add(100001, true), d = s.boss().actor;
    delete d.exp; d.questKillTarget = 1500; d.hp = 1;
    const exp = a.role.exp, copper = a.role.copper;
    s.hit(a);
    assert.equal(d.hp, 0, 'exercise the actual attack and kill path');
    assert.equal(a.role.tasks.active[12100].counts[0], 1, 'progress must be independent of EXP');
    assert.equal(a.role.exp, exp); assert.equal(a.role.copper, copper);
    s.game.killed(d, a.role.id);
    assert.equal(a.role.tasks.active[12100].counts[0], 1, 'a corpse cannot award progress again');
    assert.ok(s.packets.some(p => p.ws === a && p.id === 322 && p.body.readInt32BE(0) === 12100 && p.body[4] === 2));
  } finally { s.close(); }
});

test('quest 12100 Bug B: accepting after another player initialized the scene ensures a shared spawn immediately', t => {
  const s = setup(t);
  try {
    const b = s.add(100002), a = s.add(100001, false, 20016);
    assert.equal(s.boss(), undefined);
    s.accept(a);
    assert.deepEqual(a.role.tasks.active[12100].counts, [0], 'accept through the real NPC packet');
    const boss = s.boss();
    assert.ok(boss, 'accept must ensure a boss even though the receiving player is still in scene 20016');
    assert.ok(b.entity.visible.has(boss));
    assert.ok(s.entered.some(e => e.ws === b && e.e === boss));
    s.move(a, 20028);
    assert.ok(a.entity.visible.has(boss));
    boss.actor.hp = 1234;
    s.game.dummy(a); s.game.dummy(b);
    assert.equal(s.boss(), boss); assert.equal(boss.actor.hp, 1234, 'ensure must not heal or duplicate an existing boss');
    assert.equal([...s.world.instance(20028).entities.values()].filter(e => e.actor?.cfgId === 1500).length, 1);
  } finally { s.close(); }
});

test('quest 12100 Bug B: a player arriving with an already accepted quest bypasses the scene-init cache', t => {
  const s = setup(t);
  try {
    const b = s.add(100002), a = s.add(100001, true);
    const boss = s.boss();
    assert.ok(boss, 'late entry with an active quest must spawn in an initialized scene');
    assert.ok(a.entity.visible.has(boss)); assert.ok(b.entity.visible.has(boss));
  } finally { s.close(); }
});

test('quest 12100: Ni Ma Tinh has the existing local level-50 boss reward formula and model', t => {
  const s = setup(t);
  try {
    s.add(100001, true);
    const d = s.boss().actor;
    assert.equal(d.cfgId, 1500); assert.equal(d.model, 10010); assert.equal(d.maxHp, 493440);
    assert.equal(d.questKillTarget, 1500);
    assert.equal(d.type, 2); assert.equal(d.exp, (35 + 50 * 15) * 5);
    assert.equal(d.copper, (10 + 50 * 5) * 3);
  } finally { s.close(); }
});

test('quest 12100: the shared boss credits B as killer, not A, and normal respawn lets A finish later', t => {
  const s = setup(t);
  try {
    const a = s.add(100001, true), b = s.add(100002, true), boss = s.boss(), d = boss.actor;
    assert.ok(a.entity.visible.has(boss)); assert.ok(b.entity.visible.has(boss));
    d.hp = 1;
    const bCopper = b.role.copper;
    s.hit(b);
    assert.equal(b.role.tasks.active[12100].counts[0], 1);
    assert.equal(a.role.tasks.active[12100].counts[0], 0, 'shared visibility does not imply shared kill credit');
    assert.equal(b.role.exp, 3925); assert.equal(b.role.copper, bCopper + 780);
    s.game.dummy(a); s.game.dummy(b);
    assert.equal(d.hp, 0); assert.equal(s.boss(), boss, 'ensure keeps the corpse until normal respawn');
    t.mock.timers.tick(4999); assert.equal(d.hp, 0);
    t.mock.timers.tick(1); assert.equal(d.hp, d.maxHp);
    assert.ok(a.entity.visible.has(boss)); assert.ok(b.entity.visible.has(boss));
    d.hp = 1; s.hit(a);
    assert.equal(a.role.tasks.active[12100].counts[0], 1);
    assert.equal(b.role.tasks.active[12100].counts[0], 1);
  } finally { s.close(); }
});

test('quest 12100: B killing without the quest does not grant progress to nearby quest holder A', t => {
  const s = setup(t);
  try {
    const a = s.add(100001, true), b = s.add(100002);
    s.boss().actor.hp = 1; s.hit(b);
    assert.equal(s.boss().actor.hp, 0);
    assert.equal(a.role.tasks.active[12100].counts[0], 0);
    assert.equal(b.role.tasks.active[12100], undefined);
  } finally { s.close(); }
});

test('quest 12100: failed accept cannot spawn the boss or create quest progress', t => {
  const s = setup(t);
  try {
    s.add(100002);
    const a = s.add(100001, false, 20016);
    a.role.tasks.completed = {};
    s.accept(a);
    assert.equal(a.role.tasks.active[12100], undefined); assert.equal(s.boss(), undefined);
  } finally { s.close(); }
});

test('quest 12100: killing the boss permits normal NPC turn-in exactly once', t => {
  const s = setup(t);
  try {
    const a = s.add(100001, true);
    s.boss().actor.hp = 1; s.hit(a);
    s.move(a, 20028, 55, 36);
    const copper = a.role.copper;
    const turnIn = () => s.game.handle(a, 304, new Writer().i32(1635).i32(12100).bytes());
    turnIn();
    assert.ok(a.role.tasks.completed[12100]); assert.equal(a.role.tasks.active[12100], undefined);
    assert.equal(a.role.copper, copper + 6000);
    const after = { exp: a.role.exp, level: a.role.level, copper: a.role.copper };
    turnIn();
    assert.deepEqual({ exp: a.role.exp, level: a.role.level, copper: a.role.copper }, after);
  } finally { s.close(); }
});
