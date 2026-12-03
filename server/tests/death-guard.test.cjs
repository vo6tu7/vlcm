const { test } = require('node:test');
const assert = require('node:assert/strict');
const { World } = require('../src/world/world.cjs');
const { Writer } = require('../src/network/codec.cjs');
const buffs = require('../src/gameplay/item-buffs.cjs');

function setup() {
  const packets = [], clients = new Set();
  const world = new World({ enter: () => {}, leave: () => {} });
  const ws = { ready: true, readyState: 1, role: { id: 100001, name: 'AliveGuard',
    level: 10, party: 1, head: 10, scene: 20001, x: 90, y: 94 } };
  clients.add(ws);
  const game = require('../src/gameplay/gameplay.cjs')({ world, clients, save: () => {},
    send: (peer, id, fn) => { const w = new Writer(); fn(w); packets.push({ peer, id, body: w.bytes() }); } });
  game.init(ws.role);
  Object.assign(ws.role.combat, { hp: 0, mp: 500, mpAt: Date.now(), reviveAt: Date.now() + 4000 });
  ws.role.known[51011] = { level: 1, slot: 1 };
  ws.role.known[52006] = { level: 1, slot: 0 };
  ws.role.known[52007] = { level: 1, slot: 0 };
  ws.role.known[52008] = { level: 1, slot: 0 };
  ws.entity = { id: ws.role.id, peer: ws, scene: 20001, x: 90, y: 94, write: () => {} };
  world.add(ws.entity); game.dummy(ws);
  const target = world.instance(20001).entities.get(500001).actor;
  const close = () => { game.effects.close(); game.jump.close(); };
  const attack = () => game.handle(ws, 6, new Writer().u32(target.id).bytes());
  const cast = (skill = 51011, victim = target.id) => game.handle(ws, 200, new Writer().i32(skill).u32(victim).bytes());
  const potion = (direct = false) => {
    const item = ws.role.inventory.slots.find(it => it.id === 900001);
    const body = new Writer().i32(item.id).i16(item.slot).i32(1).bytes();
    return direct ? game.inventory.handle(ws, 260, body) : game.handle(ws, 260, body);
  };
  return { ws, game, world, target, packets, clients, close, attack, cast, potion };
}

for (const action of ['attack', 'cast', 'potion']) {
  test(`dead role cannot ${action} before its revive deadline`, () => {
    const s = setup();
    try {
      const before = structuredClone(s.ws.role), hp = s.target.hp;
      s[action]();
      assert.equal(s.target.hp, hp, 'dead caster must not damage a target');
      assert.equal(s.ws.role.combat.hp, 0, 'action must not resurrect the caster');
      assert.equal(s.ws.role.combat.mp, before.combat.mp, 'no MP charge');
      assert.deepEqual(s.ws.role.combat.cooldowns, before.combat.cooldowns, 'no cooldown charge');
      assert.equal(s.ws.role.combat.reviveAt, before.combat.reviveAt);
      assert.deepEqual(s.ws.role.inventory, before.inventory, 'no item consumption');
    } finally { s.close(); }
  });
  test(`${action} works again after normal timed revival`, () => {
    const s = setup();
    try {
      s.ws.role.combat.reviveAt = Date.now() - 1;
      s.game.tick(s.ws);
      assert.ok(s.ws.role.combat.hp > 0);
      assert.equal(s.ws.role.combat.reviveAt, undefined);
      const hp = s.target.hp;
      if (action === 'potion') s.ws.role.combat.hp = 1;
      s[action]();
      if (action === 'potion') assert.ok(s.ws.role.combat.hp > 1);
      else assert.ok(s.target.hp < hp);
    } finally { s.close(); }
  });
}

test('standalone inventory handler cannot consume HP medicine while dead', () => {
  const s = setup();
  try { const before = structuredClone(s.ws.role.inventory); s.potion(true);
    assert.equal(s.ws.role.combat.hp, 0); assert.deepEqual(s.ws.role.inventory, before);
  } finally { s.close(); }
});

test('dead support caster cannot self-heal or activate buffs', () => {
  for (const skill of [52006, 52008]) {
    const s = setup();
    try { const mp = s.ws.role.combat.mp; s.cast(skill, s.ws.role.id);
      assert.equal(s.ws.role.combat.hp, 0);
      assert.equal(s.ws.role.combat.mp, mp);
      assert.equal(s.ws.role.combat.cooldowns[skill], undefined);
      assert.equal(s.ws.role.combat.buffs[skill], undefined);
    } finally { s.close(); }
  }
});

test('group healing skips dead recipients but still heals living recipients', () => {
  const s = setup();
  try {
    const ally = { ready: true, readyState: 1, role: { id: 100002, level: 10, party: 1, head: 10, scene: 20001, x: 91, y: 94 } };
    s.game.init(ally.role); Object.assign(ally.role.combat, { hp: 0, reviveAt: Date.now() + 4000 });
    ally.entity = { id: ally.role.id, peer: ally, scene: 20001, x: 91, y: 94, write: () => {} };
    s.clients.add(ally); s.world.add(ally.entity);
    s.ws.role.combat.hp = 100;
    const deadline = ally.role.combat.reviveAt;
    s.cast(52007, s.ws.role.id);
    assert.equal(ally.role.combat.hp, 0, 'ally heal must not bypass revival');
    assert.equal(ally.role.combat.reviveAt, deadline);
    ally.role.combat.hp = 10;
    s.ws.role.combat.castUntil = 0; s.ws.role.combat.cooldowns[52007] = 0;
    s.cast(52007, s.ws.role.id);
    assert.ok(ally.role.combat.hp > 10, 'living ally can still be healed');
  } finally { s.close(); }
});

test('recovery pulses and pet healing never revive a dead owner', () => {
  const s = setup();
  try {
    buffs.recover(s.ws, { resource: 'hp', recovery: 3 }, 1000, { stats: s.game.stats, mana: () => 500 });
    assert.equal(s.ws.role.combat.hp, 0);
    s.ws.role.mounts.list.push({ id: 1, horseId: 12101, grade: 1, skills: [55005], cooldowns: {}, castUntil: 0 });
    s.ws.role.mounts.fightId = 1;
    s.game.mounts.handle(s.ws, 2080, new Writer().i32(55005).bytes());
    assert.equal(s.ws.role.combat.hp, 0);
    assert.equal(s.ws.role.mounts.list[0].cooldowns[55005], undefined);
  } finally { s.close(); }
});

test('a pending kill reward may grant EXP but level-up must not revive a dead caster', () => {
  const s = setup();
  try {
    const oldLevel = s.ws.role.level, deadline = s.ws.role.combat.reviveAt;
    Object.assign(s.target, { exp: 100000, copper: 0 });
    s.game.killed(s.target, s.ws.role.id);
    assert.ok(s.ws.role.level > oldLevel, 'the old effect kill reward remains valid');
    assert.equal(s.ws.role.combat.hp, 0, 'level-up refill is not a revival');
    assert.equal(s.ws.role.combat.reviveAt, deadline);
  } finally { s.close(); }
});

test('dead roles cannot mutate points, skill slots, appearance or claim an online box', () => {
  const s = setup();
  try {
    const before = structuredClone(s.ws.role);
    for (const [id, body] of [
      [371, new Writer().i32(1).i32(0).i32(0).i32(0).bytes()],
      [201, new Writer().i32(51011).u8(8).bytes()],
      [1200, new Writer().u8(20).bytes()],
      [535, Buffer.alloc(0)],
    ]) s.game.handle(s.ws, id, body);
    for (const key of ['points', 'free', 'known', 'head', 'inventory', 'onlineBoxNextAt']) {
      assert.deepEqual(s.ws.role[key], before[key], key + ' must remain unchanged');
    }
  } finally { s.close(); }
});

test('dead roles can query the character sheet and still revive normally', () => {
  const s = setup();
  try {
    s.game.handle(s.ws, 370, Buffer.alloc(0));
    assert.ok(s.packets.some(p => p.id === 380));
    assert.equal(s.ws.role.combat.hp, 0);
    s.game.tick(s.ws); assert.equal(s.ws.role.combat.hp, 0);
    s.ws.role.combat.reviveAt = Date.now() - 1;
    s.game.tick(s.ws); assert.ok(s.ws.role.combat.hp > 0);
  } finally { s.close(); }
});
