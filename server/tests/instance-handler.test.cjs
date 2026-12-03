const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const acorn = require('acorn');
const createInstance = require('../src/gameplay/instance.cjs');
const createInventory = require('../src/gameplay/inventory.cjs');
const { reward } = require('../src/gameplay/progression.cjs');
const { Writer, frames } = require('../src/network/codec.cjs');

const bytes = callback => { const w = new Writer(); callback?.(w); return w.bytes(); };
const fullBag = () => Array.from({ length: 30 }, (_, index) => ({ slot: 100 + index, id: 2001, count: 1 }));
class Reader {
  constructor(body) { this.body = body; this.offset = 0; this.bad = false; }
  get left() { return this.body.length - this.offset; }
  number(method, size) {
    assert.ok(this.left >= size, 'response must contain the entire declared field');
    const value = this.body[method](this.offset); this.offset += size; return value;
  }
  u8() { return this.number('readUInt8', 1); }
  u16() { return this.number('readUInt16BE', 2); }
  i16() { return this.number('readInt16BE', 2); }
  u32() { return this.number('readUInt32BE', 4); }
  i32() { return this.number('readInt32BE', 4); }
  str() {
    const length = this.u16(); assert.ok(this.left >= length);
    const value = this.body.toString('utf8', this.offset, this.offset + length); this.offset += length; return value;
  }
}
let parsers;
function clientParsers() {
  if (parsers) return parsers;
  const filename = path.resolve(__dirname, '../../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/main.js');
  const source = fs.readFileSync(filename, 'utf8'), ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'module' });
  // Extract the actual shipped protocol readers and string decoders, excluding UI/startup.
  const functions = ['a', 'b', 'rj', 'CU', 'EU', 'SU', 'LU'].map(name => {
    const node = ast.body.find(node => node.type === 'FunctionDeclaration' && node.id.name === name);
    assert.ok(node, 'shipped instance parser ' + name); return source.slice(node.start, node.end);
  }).join('\n');
  const defaultDifficulty = ast.body.filter(node => node.type === 'VariableDeclaration')
    .flatMap(node => node.declarations).find(node => node.id.name === 'Af');
  assert.ok(defaultDifficulty, 'shipped default difficulty definition');
  parsers = vm.runInNewContext(functions + '\nconst Af=' + source.slice(defaultDifficulty.init.start, defaultDifficulty.init.end)
    + ';({ list:CU, ask:EU, state:SU, ports:LU })');
  return parsers;
}
function clientParse(kind, packet) {
  assert.ok(packet, 'received ' + kind + ' response');
  const r = new Reader(packet.body), value = clientParsers()[kind](r);
  assert.equal(r.left, 0, 'actual shipped ' + kind + ' parser consumes the entire payload');
  assert.equal(r.bad, false); return JSON.parse(JSON.stringify(value));
}
function scalar(packet, fields) {
  assert.ok(packet); const r = new Reader(packet.body), value = {};
  for (const [key, type] of fields) value[key] = r[type]();
  assert.equal(r.left, 0); return value;
}
let nextId = 960000;
function harness({ team = false, slots = [], level = 60, timeLimitMs = 1800000, reviveFailure } = {}) {
  let now = 1700000000000, info;
  const control = { refuseScene: undefined }, packets = [], transfers = [], saves = [];
  const scenes = new Map([
    [20002, { id: 20002, npcs: [{ id: 1656, x: 59, y: 67 }], trans: [] }],
    [20198, { id: 20198, npcs: [], trans: [
      { id: 1302, x: 9, y: 40, target: 20002, targetName: 'Tương Dương' },
      { id: 1303, x: 12, y: 40, target: 20201, targetName: 'Tầng tiếp theo' },
    ] }],
    [20201, { id: 20201, npcs: [], trans: [{ id: 1305, x: 65, y: 43, target: 20002, targetName: 'Tương Dương' }] }],
    [20202, { id: 20202, npcs: [], trans: [] }],
    [20177, { id: 20177, npcs: [], trans: [] }],
    [20208, { id: 20208, npcs: [], trans: [{ id: 1312, x: 9, y: 40, target: 20002, targetName: 'Tương Dương' }] }],
  ]);
  const make = (name, x = 59, y = 67) => ({ ready: true, readyState: 1, role: {
    id: ++nextId, name, party: 1, head: 10, level, exp: 100, free: 10, scene: 20002, x, y,
    copper: 12345, wallet: { gold: 50, locked: 10 }, combat: { hp: 1000, mp: 500, buffs: {}, cooldowns: {} },
    inventory: { pages: 1, cooldown: 0, originalCatalogVersion: 1, slots: structuredClone(slots) },
  } });
  const a = make('Đội trưởng'), b = make('Thành viên', 60, 68), clients = new Set([a, b]);
  if (team) info = { leader: a.role.id, members: [a.role.id, b.role.id] };
  const send = (ws, id, callback) => {
    const body = bytes(callback), raw = Buffer.alloc(body.length + 6);
    raw.writeUInt16BE(raw.length); raw.writeInt32BE(id, 2); body.copy(raw, 6);
    const decoded = frames(raw); assert.equal(decoded.length, 1); assert.equal(raw.readUInt16BE(), raw.length);
    packets.push({ ws, id: decoded[0].id, body: decoded[0].body, raw });
  };
  const save = () => saves.push(structuredClone([a.role, b.role]));
  const inventory = createInventory({ send, save });
  const manager = createInstance({ send, clients, save, inventory, reward, scenes, now: () => now, timeLimitMs,
    team: ws => info?.members.includes(ws.role.id) ? info : null,
    transfer: (ws, scene, point) => {
      transfers.push({ ws, scene, point: point && structuredClone(point) });
      if (scene === control.refuseScene || (scene === 20198 && ws.role.id === control.refuseRole) || !scenes.has(scene)) return false;
      Object.assign(ws.role, { scene, ...(point || { x: 9, y: 40 }) }); return true;
    },
    notice: (ws, text) => send(ws, 112, w => w.u8(1).str(text)),
    revive: ws => {
      ws.role.combat.hp = 1000;
      if (reviveFailure === 'throw') throw Error('revive failed after HP mutation');
      return reviveFailure !== 'false';
    } });
  for (const ws of clients) manager.init(ws.role);
  const call = (ws, id, callback) => manager.handle(ws, id, bytes(callback));
  const enter = (ws = a, map = 20198, mode = 1, difficulty = 0, npc = 1656) => call(ws, 651, w => w.i32(npc).i32(map).u8(mode).u8(difficulty));
  const last = (ws, id) => packets.findLast(p => p.ws === ws && p.id === id);
  return { a, b, clients, manager, inventory, scenes, packets, transfers, saves, control, call, enter, last,
    advance: ms => { now += ms; },
    team: () => info,
    third: () => { const c = make('Người ngoài'); clients.add(c); manager.init(c.role); return c; } };
}
function assets(role) {
  return structuredClone({ inventory: role.inventory, wallet: role.wallet, exp: role.exp,
    copper: role.copper, level: role.level, free: role.free, instances: role.instances });
}
function unchanged(h) { const before = structuredClone([h.a.role, h.b.role]); return () => assert.deepEqual([h.a.role, h.b.role], before); }

test('instance handler: 650 returns exact S670 rows consumable by the shipped client parser', () => {
  const h = harness(); assert.equal(h.call(h.a, 650, w => w.i32(1656)), true);
  const data = clientParse('list', h.last(h.a, 670));
  assert.equal(data.npcId, 1656); assert.equal(data.list.length, 5);
  assert.deepEqual(data.list.map(row => [row.id, row.mapId, row.max]), [[1, 20198, 3], [2, 20201, 3], [3, 20202, 3], [6, 20177, 2], [13, 20208, 2]]);
  for (const row of data.list) {
    const definition = h.manager.definitions[row.id];
    assert.equal(row.name, definition.name); assert.equal(row.levelMin, definition.levelLow); assert.equal(row.levelMax, 0);
    assert.equal(row.entered, 0); assert.equal(row.flags, 3); assert.equal(row.rewardGrade, 1);
    assert.deepEqual(row.mucs, [{ level: 0, name: 'Sơ', minLevel: definition.levelLow, reward: 100 }]);
    assert.deepEqual(row.rewards.map(item => [item.id, item.count]), [[definition.itemReward, 1]]);
  }
});

test('instance handler: 651 uses mapId, publishes run state and server-owned exits', () => {
  const h = harness(); const origin = { scene: h.a.role.scene, x: h.a.role.x, y: h.a.role.y };
  assert.equal(h.enter(), true); assert.equal(h.a.role.activeInstance.id, 1); assert.equal(h.a.role.scene, 20198);
  assert.deepEqual(h.a.role.activeInstance.returnTo, origin); assert.equal(h.a.role.instances.counts[1], 1);
  const state = clientParse('state', h.last(h.a, 675)), ports = clientParse('ports', h.last(h.a, 678));
  assert.equal(state.id, 1); assert.equal(state.elapsedMs, 0); assert.equal(state.lifeMs, 1800000);
  assert.equal(ports.sceneId, 20198); assert.deepEqual(ports.ports.map(p => [p.id, p.x, p.y]), [[1302, 9, 40], [1303, 12, 40]]);
});

test('instance handler: 651 rejects IDs, NPC spoofing, distance, unsupported mode/difficulty, level and exhausted turns', async t => {
  const cases = [
    ['instance ID is not mapId', h => h.enter(h.a, 1)],
    ['wrong NPC', h => h.enter(h.a, 20198, 1, 0, 999)],
    ['far from NPC', h => { h.a.role.x = 10; return h.enter(); }],
    ['wrong scene', h => { h.a.role.scene = 20201; return h.enter(); }],
    ['unsupported mode', h => h.enter(h.a, 20198, 3)],
    ['unsupported difficulty', h => h.enter(h.a, 20198, 1, 1)],
    ['below minimum level', h => { h.a.role.level = 14; return h.enter(); }],
    ['daily turns exhausted', h => { h.a.role.instances.counts[1] = 3; return h.enter(); }],
  ];
  for (const [name, action] of cases) await t.test(name, () => {
    const h = harness(), before = assets(h.a.role); action(h);
    assert.equal(h.a.role.activeInstance, undefined); assert.equal(h.transfers.length, 0);
    assert.deepEqual(h.a.role.inventory, before.inventory); assert.equal(h.a.role.copper, before.copper); assert.equal(h.a.role.exp, before.exp);
    const message = scalar(h.last(h.a, 674), [['message', 'str']]); assert.ok(message.message.length > 0);
  });
});

test('instance handler: each instance retains its original 3/2 daily-entry limit', () => {
  const h = harness();
  for (let count = 1; count <= 3; count++) {
    h.enter(); assert.equal(h.a.role.activeInstance.id, 1); assert.equal(h.a.role.instances.counts[1], count);
    assert.equal(h.manager.leave(h.a).ok, true);
  }
  h.enter(); assert.equal(h.a.role.activeInstance, undefined); assert.equal(h.a.role.instances.counts[1], 3);
  h.call(h.a, 650, w => w.i32(1656));
  const row = clientParse('list', h.last(h.a, 670)).list.find(row => row.id === 1);
  assert.equal(row.entered, 3); assert.equal(row.max, 3); assert.equal(row.flags & 1, 0);
});

test('instance handler: team Ask is server-owned and moves everyone only after acceptance; replay cannot spend again', () => {
  const h = harness({ team: true }), before = unchanged(h); h.enter(); before();
  const ask = clientParse('ask', h.last(h.b, 671));
  assert.ok(Number.isInteger(ask.id) && ask.id > 0); assert.equal(ask.leader, h.a.role.id); assert.equal(ask.seconds, 30);
  assert.deepEqual(ask.members.map(m => [m.id, m.status]), [[h.a.role.id, 1], [h.b.role.id, 3]]);
  const outsider = h.third(); h.call(outsider, 652, w => w.i32(ask.id).u8(1)); before();
  h.call(h.b, 652, w => w.i32(ask.id + 1).u8(1)); before();
  h.call(h.b, 652, w => w.i32(ask.id).u8(1));
  for (const ws of [h.a, h.b]) { assert.equal(ws.role.activeInstance.id, 1); assert.equal(ws.role.instances.counts[1], 1); }
  assert.equal(h.transfers.length, 2);
  const settled = unchanged(h); h.call(h.b, 652, w => w.i32(ask.id).u8(1)); settled(); assert.equal(h.transfers.length, 2);
});

test('instance handler: team refusal/expiration and nonleader request never move members or use turns', async t => {
  for (const action of ['refuse', 'expire', 'nonleader']) await t.test(action, () => {
    const h = harness({ team: true }), before = unchanged(h);
    if (action === 'nonleader') h.enter(h.b);
    else {
      h.enter(); const ask = clientParse('ask', h.last(h.b, 671));
      if (action === 'expire') { h.advance(30001); h.manager.tick(h.a); }
      h.call(h.b, 652, w => w.i32(ask.id).u8(action === 'refuse' ? 2 : 1));
      h.call(h.b, 652, w => w.i32(ask.id).u8(1));
    }
    before(); assert.equal(h.transfers.length, 0);
  });
});

test('instance handler: solo-only Tàng Kinh Các rejects team entry', () => {
  const h = harness({ team: true }), before = unchanged(h); h.enter(h.a, 20208);
  before(); assert.equal(h.transfers.length, 0); assert.equal(h.packets.filter(p => p.id === 671).length, 0);
});

test('instance handler: team membership and eligibility are checked again when the invitation is accepted', async t => {
  for (const change of ['leader changed', 'member left', 'member offline', 'member low level']) await t.test(change, () => {
    const h = harness({ team: true }); h.enter(); const ask = clientParse('ask', h.last(h.b, 671));
    if (change === 'leader changed') h.team().leader = h.b.role.id;
    else if (change === 'member left') h.team().members.pop();
    else if (change === 'member offline') h.b.ready = false;
    else h.b.role.level = 14;
    const before = unchanged(h); h.call(h.b, 652, w => w.i32(ask.id).u8(1));
    before(); assert.equal(h.transfers.length, 0);
  });
});

test('instance handler: a refused second team transfer restores both members and their entry counts', () => {
  const h = harness({ team: true }), before = unchanged(h); h.enter();
  const ask = clientParse('ask', h.last(h.b, 671)); h.control.refuseRole = h.b.role.id;
  h.call(h.b, 652, w => w.i32(ask.id).u8(1));
  before(); assert.equal(h.a.role.activeInstance, undefined); assert.equal(h.b.role.activeInstance, undefined);
  assert.ok(h.transfers.some(move => move.ws === h.a && move.scene === 20002 && move.point.x === 59 && move.point.y === 67));
});

test('instance handler: portals require published nearby coordinates and a matching pending confirmation', () => {
  const h = harness();
  h.scenes.get(20198).trans.push({ id: 1310, x: 10, y: 40, target: 20002, targetName: 'Cổng cạnh bên' });
  h.enter(); const before = unchanged(h), moves = h.transfers.length;
  h.call(h.a, 655, w => w.i16(9).i16(40)); before(); assert.equal(h.transfers.length, moves);
  h.call(h.a, 654, w => w.i16(1).i16(1)); before();
  h.a.role.x = 50; h.a.role.y = 50; h.call(h.a, 654, w => w.i16(9).i16(40));
  assert.equal(h.packets.filter(p => p.id === 679).length, 0);
  h.a.role.x = 9; h.a.role.y = 40; h.call(h.a, 654, w => w.i16(9).i16(40));
  assert.deepEqual(scalar(h.last(h.a, 679), [['x', 'i16'], ['y', 'i16'], ['text', 'str']]).x, 9);
  h.call(h.a, 655, w => w.i16(10).i16(40)); assert.ok(h.a.role.activeInstance);
  h.call(h.a, 655, w => w.i16(9).i16(40)); assert.ok(h.a.role.activeInstance, 'mismatched confirmation invalidates the pending prompt');
  h.call(h.a, 654, w => w.i16(9).i16(40));
  h.call(h.a, 655, w => w.i16(9).i16(40));
  assert.equal(h.a.role.activeInstance, undefined); assert.equal(h.a.role.scene, 20002); assert.equal(h.a.role.x, 59); assert.equal(h.a.role.y, 67);
  const returned = unchanged(h); h.call(h.a, 655, w => w.i16(9).i16(40)); returned();
});

test('instance handler: expired portal confirmation cannot transfer the player', () => {
  const h = harness(); h.enter(); h.call(h.a, 654, w => w.i16(9).i16(40)); h.advance(30001);
  const before = unchanged(h), moves = h.transfers.length; h.call(h.a, 655, w => w.i16(9).i16(40));
  before(); assert.equal(h.transfers.length, moves);
});

test('instance handler: a published interior portal needs confirmation and keeps the original return point', () => {
  const h = harness(); h.enter(); const origin = structuredClone(h.a.role.activeInstance.returnTo);
  h.a.role.x = 12; h.a.role.y = 40;
  h.call(h.a, 654, w => w.i16(12).i16(40)); h.call(h.a, 655, w => w.i16(12).i16(40));
  assert.equal(h.a.role.scene, 20201); assert.deepEqual(h.a.role.activeInstance.returnTo, origin);
  assert.equal(h.manager.leave(h.a).ok, true); assert.equal(h.a.role.scene, origin.scene); assert.equal(h.a.role.x, origin.x); assert.equal(h.a.role.y, origin.y);
});

test('instance handler: 657 flower resurrection requires death, consumes one server-owned rose and rejects replay', () => {
  const h = harness({ slots: [{ slot: 100, id: 1201, count: 2 }] }); h.enter();
  const before = unchanged(h); h.call(h.a, 657, w => w.u8(1)); before();
  h.a.role.combat.hp = 0; h.manager.death(h.a);
  assert.deepEqual(scalar(h.last(h.a, 680), [['seconds', 'u8'], ['flags', 'u8']]), { seconds: 30, flags: 0 });
  h.call(h.a, 657, w => w.u8(1));
  assert.equal(h.a.role.combat.hp, 1000); assert.equal(h.a.role.inventory.slots[0].count, 1);
  assert.equal(h.a.role.scene, 20198); assert.ok(h.a.role.activeInstance);
  assert.equal(scalar(h.last(h.a, 681), [['ok', 'u8']]).ok, 1);
  h.call(h.a, 657, w => w.u8(1)); assert.equal(h.a.role.inventory.slots[0].count, 1);
});

test('instance handler: missing flowers, invalid revive modes and instance13 reject in-place revival', async t => {
  for (const reason of ['missing rose', 'bad mode', 'instance13']) await t.test(reason, () => {
    const h = harness({ slots: reason === 'missing rose' ? [] : [{ slot: 100, id: 1206, count: 1 }] });
    h.enter(h.a, reason === 'instance13' ? 20208 : 20198); h.a.role.combat.hp = 0;
    const before = unchanged(h); h.call(h.a, 657, w => w.u8(reason === 'bad mode' ? 0 : 1));
    before(); assert.equal(h.packets.filter(p => p.id === 681).length, 0);
  });
});

test('instance handler: town resurrection returns exactly to the origin without consuming flowers or granting rewards', () => {
  const h = harness({ slots: [{ slot: 100, id: 1201, count: 2 }] }); h.enter(); h.a.role.combat.hp = 0;
  const before = assets(h.a.role); h.call(h.a, 657, w => w.u8(2));
  assert.equal(h.a.role.combat.hp, 1000); assert.equal(h.a.role.activeInstance, undefined);
  assert.deepEqual({ scene: h.a.role.scene, x: h.a.role.x, y: h.a.role.y }, { scene: 20002, x: 59, y: 67 });
  assert.deepEqual(assets(h.a.role), before);
});

test('instance handler: unsupported 653/656/658 always return false, including malformed payloads', () => {
  const h = harness(); h.enter(); const before = unchanged(h), sent = h.packets.length;
  for (const id of [653, 656, 658, 999999]) for (const payload of [undefined, Buffer.alloc(0), Buffer.alloc(99)]) {
    assert.equal(h.manager.handle(h.a, id, payload), false); before();
  }
  assert.equal(h.packets.length, sent);
});

test('instance handler: every malformed supported packet length is refused before touching role state', () => {
  const h = harness(); const before = unchanged(h);
  for (const [id, size] of [[650, 4], [651, 10], [652, 5], [654, 4], [655, 4], [657, 1]]) {
    for (const payload of [undefined, 'bad', Buffer.alloc(size - 1), Buffer.alloc(size + 1)]) {
      assert.equal(h.manager.handle(h.a, id, payload), true); before();
    }
  }
  assert.equal(h.transfers.length, 0); assert.equal(h.saves.length, 0);
  assert.equal(h.packets.filter(p => p.id === 674).length, 24);
});

test('instance handler: timeout returns to origin without completion rewards or entry refunds', () => {
  const h = harness({ timeLimitMs: 1000 }); h.enter(); const before = assets(h.a.role);
  h.advance(999); h.manager.tick(h.a); assert.ok(h.a.role.activeInstance);
  h.advance(1); h.manager.tick(h.a);
  assert.equal(h.a.role.activeInstance, undefined); assert.deepEqual(assets(h.a.role), before);
  assert.deepEqual({ scene: h.a.role.scene, x: h.a.role.x, y: h.a.role.y }, { scene: 20002, x: 59, y: 67 });
  assert.equal(h.manager.complete(h.a).ok, false);
});

test('instance handler: a full bag still rolls core completion back after packet-based entry', () => {
  const h = harness({ slots: fullBag() }); h.enter(); const before = unchanged(h);
  assert.equal(h.manager.complete(h.a).ok, false); before();
  h.a.role.inventory.slots.pop(); assert.equal(h.manager.complete(h.a).ok, true);
  assert.equal(h.a.role.inventory.slots.find(it => it.id === 2010)?.count, 1); assert.equal(h.a.role.activeInstance, undefined);
});

test('instance handler: failed revive callbacks cannot consume flowers, leak HP or report success', async t => {
  for (const reviveFailure of ['false', 'throw']) await t.test(reviveFailure, () => {
    const h = harness({ slots: [{ slot: 100, id: 1201, count: 2 }], reviveFailure }); h.enter(); h.a.role.combat.hp = 0;
    const before = unchanged(h), saves = h.saves.length;
    h.call(h.a, 657, w => w.u8(1)); before();
    assert.equal(h.a.role.inventory.slots[0].count, 2); assert.equal(h.a.role.combat.hp, 0);
    assert.equal(h.packets.filter(p => p.id === 681).length, 0); assert.equal(h.saves.length, saves);
    assert.ok(h.last(h.a, 674));
  });
});
