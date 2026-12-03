'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const acorn = require('acorn');
const { Writer } = require('../src/network/codec.cjs');
const { World } = require('../src/world/world.cjs');

const sourceRoot = path.resolve(__dirname, '../../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src');
const bytes = build => { const w = new Writer(); build?.(w); return w.bytes(); };
class Reader {
  constructor(body) { this.body = body; this.offset = 0; this.bad = false; }
  get left() { return this.body.length - this.offset; }
  number(method, size) {
    assert.ok(this.left >= size, 'the shipped parser must receive the full field');
    const value = this.body[method](this.offset); this.offset += size; return value;
  }
  u8() { return this.number('readUInt8', 1); }
  u16() { return this.number('readUInt16BE', 2); }
  i16() { return this.number('readInt16BE', 2); }
  i32() { return this.number('readInt32BE', 4); }
  u32() { return this.number('readUInt32BE', 4); }
  f64() { return this.number('readDoubleBE', 8); }
  str() {
    const length = this.u16(); assert.ok(this.left >= length);
    const value = this.body.toString('utf8', this.offset, this.offset + length); this.offset += length; return value;
  }
}
let client;
function shippedClient() {
  if (client) return client;
  const taskSource = fs.readFileSync(path.join(sourceRoot, 'chunk-2VQ6R7QO.js'), 'utf8');
  const taskAst = acorn.parse(taskSource, { ecmaVersion: 'latest', sourceType: 'module' });
  const taskFunctions = taskAst.body.filter(n => n.type === 'FunctionDeclaration')
    .map(n => taskSource.slice(n.start, n.end)).join('\n');
  const menu = vm.runInNewContext(taskFunctions + ';pe');
  const main = fs.readFileSync(path.join(sourceRoot, 'main.js'), 'utf8');
  const ast = acorn.parse(main, { ecmaVersion: 'latest', sourceType: 'module' });
  const functions = ['a', 'b', 'rj', 'CU'].map(name => {
    const n = ast.body.find(n => n.type === 'FunctionDeclaration' && n.id.name === name);
    assert.ok(n, 'shipped client function ' + name); return main.slice(n.start, n.end);
  }).join('\n');
  const vars = ast.body.filter(n => n.type === 'VariableDeclaration').flatMap(n => n.declarations);
  const declare = names => names.map(name => {
    const n = vars.find(n => n.id.name === name); assert.ok(n, 'shipped declaration ' + name);
    return 'const ' + name + '=' + main.slice(n.init.start, n.init.end) + ';';
  }).join('\n');
  let callback;
  function visit(n) {
    if (!n || typeof n !== 'object') return;
    if (n.type === 'CallExpression' && n.arguments[1]?.type === 'ArrowFunctionExpression') {
      const code = main.slice(n.arguments[1].start, n.arguments[1].end);
      if (code.includes('===vU') && code.includes("qo[")) callback = n.arguments[1];
    }
    for (const value of Object.values(n)) if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') visit(value);
  }
  visit(ast); assert.ok(callback, 'shipped instance npc:function listener');
  client = {
    menu,
    list: vm.runInNewContext(functions + declare(['Af']) + ';CU'),
    click(send, open) {
      return vm.runInNewContext(functions + declare(['vU', 'qo']) + ';(' + main.slice(callback.start, callback.end) + ')',
        { al4: { send }, ali: { open } });
    },
  };
  return client;
}
function parse(fn, packet) {
  assert.ok(packet, 'server sent expected response');
  const reader = new Reader(packet.body), result = fn(reader);
  assert.equal(reader.left, 0, 'the actual shipped parser consumes the whole payload');
  assert.equal(reader.bad, false); return JSON.parse(JSON.stringify(result));
}
function setup(t, level = 60) {
  const scene = require('../../resolved-data/scene/20002.json');
  const npc = scene.npcs.find(n => n.id === 1656); assert.ok(npc);
  const packets = [], transfers = [], clients = new Set();
  const ws = { ready: true, readyState: 1, role: { id: 970001, name: 'NPC menu test',
    scene: 20002, x: npc.x, y: npc.y, level, party: 1, head: 10 } };
  clients.add(ws);
  const world = new World({ enter() {}, leave() {} });
  const game = require('../src/gameplay/gameplay.cjs')({ world, clients,
    scenes: new Map([[20002, scene]]), save() {},
    transfer(peer, id) { transfers.push(id); peer.role.scene = id; return true; },
    send(peer, id, build) { packets.push({ peer, id, body: bytes(build) }); },
  });
  game.init(ws.role);
  t.after(() => { game.trade.close(); game.marriage.close(); game.effects.close(); game.jump.close(); });
  const last = id => packets.findLast(p => p.id === id);
  return { game, ws, npc, packets, transfers, last };
}

test('NPC1656 publishes the instance function and the unchanged client click opens C650/S670', t => {
  const s = setup(t), shipped = shippedClient();
  assert.equal(s.game.handle(s.ws, 300, bytes(w => w.i32(1656))), true);
  const menu = parse(shipped.menu, s.last(320));
  assert.equal(menu.npcId, 1656);
  const action = menu.funcs.find(row => row.id === 16);
  assert.ok(action, 'Truyền Tống must advertise function16 instead of offering only Leave');
  assert.equal(action.kind, 0); assert.ok(action.name.length > 0);
  const sent = [], opened = [];
  const click = shipped.click((id, build) => {
    const body = bytes(build); sent.push({ id, body });
    assert.equal(s.game.handle(s.ws, id, body), true);
  }, id => opened.push(id));
  const event = { func: action.id, npcId: menu.npcId, handled: false };
  click(event);
  assert.equal(event.handled, true); assert.deepEqual(opened, [1656]);
  assert.equal(sent.length, 1); assert.equal(sent[0].id, 650);
  assert.equal(sent[0].body.readInt32BE(), 1656);
  const list = parse(shipped.list, s.last(670));
  assert.equal(list.npcId, 1656); assert.equal(list.list.length, 5);
  assert.deepEqual(list.list.map(row => row.id), [1, 2, 3, 6, 13]);
  assert.deepEqual(s.transfers, [], 'opening the menu cannot enter a dungeon or spend a daily turn');
  assert.equal(s.ws.role.activeInstance, undefined);
});

test('the menu remains accessible below entry level while C651 still enforces level and daily limits', t => {
  const s = setup(t, 1), shipped = shippedClient();
  s.game.handle(s.ws, 300, bytes(w => w.i32(1656)));
  const menu = parse(shipped.menu, s.last(320)); assert.ok(menu.funcs.some(row => row.id === 16));
  s.game.handle(s.ws, 650, bytes(w => w.i32(1656)));
  const list = parse(shipped.list, s.last(670));
  assert.equal(list.list.every(row => (row.flags & 1) === 0), true, 'no eligible entries at level1');
  const enter = () => s.game.handle(s.ws, 651, bytes(w => w.i32(1656).i32(20198).u8(1).u8(0)));
  enter(); assert.ok(s.last(674)); assert.deepEqual(s.transfers, []);
  s.ws.role.level = 60; s.ws.role.instances.counts[1] = 3;
  enter(); assert.deepEqual(s.transfers, []); assert.equal(s.ws.role.instances.counts[1], 3);
});

test('remote, spoofed and ordinary NPC interactions cannot expose or bypass instance entry', t => {
  const s = setup(t), shipped = shippedClient();
  s.ws.role.x += 20;
  s.game.handle(s.ws, 300, bytes(w => w.i32(1656)));
  assert.equal(s.last(320), undefined);
  s.game.handle(s.ws, 650, bytes(w => w.i32(1656)));
  assert.equal(s.last(670), undefined); assert.ok(s.last(674));
  const merchant = require('../../resolved-data/scene/20002.json').npcs.find(n => n.id === 1080);
  Object.assign(s.ws.role, { x: merchant.x, y: merchant.y });
  s.game.handle(s.ws, 300, bytes(w => w.i32(1080)));
  const menu = parse(shipped.menu, s.last(320));
  assert.equal(menu.funcs.some(row => row.id === 16), false);
  assert.ok(menu.funcs.some(row => row.id === 8), 'existing warehouse function is preserved');
  s.game.handle(s.ws, 650, bytes(w => w.i32(1080)));
  assert.equal(s.last(670), undefined); assert.deepEqual(s.transfers, []);
});
