'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const acorn = require('acorn');
const { World } = require('../src/world/world.cjs');
const { Writer } = require('../src/network/codec.cjs');

function setup(t, { roses = 2 } = {}) {
  const packets = [], transfers = [], control = {};
  const world = new World({ enter() {}, leave() {} });
  const make = id => ({ ready: true, readyState: 1, role: { id, name: 'Revive' + id,
    level: 30, party: 1, head: 10, scene: 20001, x: 90, y: 94,
    inventory: { pages: 1, originalCatalogVersion: 1, cooldown: 0,
      slots: roses ? [{ id: 1201, slot: 100, count: roses }] : [] } } });
  const ws = make(100001), observer = make(100002), clients = new Set([ws, observer]);
  const game = require('../src/gameplay/gameplay.cjs')({ world, clients,
    save() { if (control.failSave) throw Error('disk failure'); },
    send(peer, id, build) { const w = new Writer(); build(w); packets.push({ peer, id, body: w.bytes() }); },
    transfer(peer, scene, point) {
      if (control.throwTransfer) throw Error('transfer failure');
      if (control.failTransfer) return false;
      transfers.push({ scene, point });
      world.remove(peer.entity);
      Object.assign(peer.role, { scene, ...(point || { x: 31, y: 62 }) });
      peer.entity = null; peer.ready = false;
      return true;
    },
  });
  for (const peer of clients) {
    game.init(peer.role);
    peer.entity = { id: peer.role.id, scene: peer.role.scene, x: 90, y: 94, peer };
    world.add(peer.entity);
  }
  t.after(() => { game.effects.close(); game.jump.close(); game.trade.close(); game.marriage.close(); });
  const kill = () => { ws.role.combat.hp = 1; game.monsterHurt(ws, { id: 500001, type: 2, level: 100 }); };
  const reply = mode => game.handle(ws, 657, Buffer.from([mode]));
  const own = id => packets.filter(p => p.peer === ws && p.id === id);
  return { ws, observer, game, world, packets, control, transfers, kill, reply, own };
}

test('lethal player damage sends corpse coordinates before the private revive dialog', t => {
  const s = setup(t); s.kill();
  assert.equal(s.ws.role.combat.hp, 0);
  assert.deepEqual(s.own(680).map(p => [...p.body]), [[30, 0]], 'S680 opens the shipped C657 dialog');
  assert.equal(s.packets.some(p => p.peer === s.observer && p.id === 680), false);
  const dead = s.own(111)[0];
  assert.equal(dead.body.length, 12, 'S111 includes authoritative corpse coordinates');
  assert.equal(dead.body.readUInt32BE(), s.ws.role.id);
  assert.equal(dead.body.readUInt32BE(4), 500001);
  assert.equal(dead.body.readInt16BE(8), s.ws.role.x);
  assert.equal(dead.body.readInt16BE(10), s.ws.role.y);
  assert.ok(s.packets.indexOf(dead) < s.packets.indexOf(s.own(680)[0]));
  s.ws.role.combat.reviveAt = Date.now() - 1;
  s.game.tick(s.ws);
  assert.equal(s.ws.role.combat.hp, 0, 'the old four-second timer must not bypass the dialog');
  s.game.monsterHurt(s.ws, { id: 500001, type: 2, level: 100 });
  assert.equal(s.own(680).length, 1, 'a corpse cannot be killed or prompted twice');
});

test('C657/1 outside instances spends one rose, fills HP and revives the corpse in place', t => {
  const s = setup(t); s.kill();
  const location = { scene: s.ws.role.scene, x: s.ws.role.x, y: s.ws.role.y };
  assert.equal(s.reply(1), true);
  assert.equal(s.ws.role.combat.hp, s.game.stats(s.ws.role).hp);
  assert.deepEqual({ scene: s.ws.role.scene, x: s.ws.role.x, y: s.ws.role.y }, location);
  assert.equal(s.ws.role.inventory.slots[0].count, 1);
  assert.equal(s.ws.role.combat.reviveAt, undefined);
  const revived = s.own(115)[0];
  assert.ok(revived, 'S115 clears client dead animation; an HP update alone does not');
  assert.equal(revived.body.length, 12);
  assert.equal(revived.body.readUInt32BE(), s.ws.role.id);
  assert.equal(revived.body.readInt16BE(4), location.x);
  assert.equal(revived.body.readInt16BE(6), location.y);
  assert.equal(revived.body.readInt32BE(8), s.ws.role.combat.hp);
  assert.ok(s.packets.some(p => p.peer === s.observer && p.id === 115));
  assert.deepEqual([...s.own(681)[0].body], [1]);
  s.reply(1);
  assert.equal(s.ws.role.inventory.slots[0].count, 1, 'replaying C657 cannot spend another rose');
});

test('C657/2 outside instances returns to the safe town and fills HP without spending roses', t => {
  const s = setup(t); s.kill(); s.reply(2);
  assert.equal(s.ws.role.combat.hp, s.game.stats(s.ws.role).hp);
  assert.equal(s.ws.role.scene, 20002);
  assert.deepEqual({ x: s.ws.role.x, y: s.ws.role.y }, { x: 31, y: 62 });
  assert.deepEqual(s.transfers, [{ scene: 20002, point: undefined }]);
  assert.equal(s.ws.role.inventory.slots[0].count, 2);
  assert.ok(s.own(681).length);
});

test('missing roses, refused town transfers and malformed C657 do not resurrect or spend anything', t => {
  const s = setup(t, { roses: 0 }); s.kill();
  const before = structuredClone(s.ws.role);
  s.reply(1); s.control.failTransfer = true; s.reply(2);
  s.control.failTransfer = false; s.control.throwTransfer = true; s.reply(2);
  for (const body of [Buffer.alloc(0), Buffer.from([1, 2]), Buffer.from([0]), Buffer.from([3])]) s.game.handle(s.ws, 657, body);
  assert.deepEqual(s.ws.role, before);
  assert.equal(s.own(115).length, 0); assert.equal(s.own(681).length, 0);
  assert.ok(s.own(680).length > 1, 'failed choices reopen the dialog, which the client closes on click');
});

test('a trade commit lock keeps assets locked and reopens a rejected revive choice', t => {
  const s = setup(t); s.kill();
  const before = structuredClone(s.ws.role), count = s.own(680).length;
  t.mock.method(s.game.trade, 'guard', () => true);
  s.reply(1);
  assert.deepEqual(s.ws.role, before);
  assert.equal(s.own(680).length, count + 1);
  assert.equal(s.own(115).length, 0); assert.equal(s.own(681).length, 0);
});

test('failed rose transaction restores HP and the bag without publishing a revive success', t => {
  const s = setup(t); s.kill();
  const before = structuredClone(s.ws.role);
  s.control.failSave = true; s.reply(1);
  assert.deepEqual(s.ws.role, before);
  assert.equal(s.own(115).length, 0); assert.equal(s.own(681).length, 0);
});

test('restoring a dead player after SceneReady sends corpse state then the dialog again', t => {
  const s = setup(t);
  s.ws.role.combat.hp = -12;
  assert.equal(typeof s.game.death, 'function');
  s.game.death(s.ws);
  assert.equal(s.ws.role.combat.hp, 0, 'legacy negative HP is clamped');
  assert.ok(s.own(111).length); assert.ok(s.own(680).length);
  s.reply(1); assert.equal(s.ws.role.combat.hp, s.game.stats(s.ws.role).hp);
});

// Execute the original client callback to prove S115 actually releases the
// corpse state, instead of merely testing a second copy of its binary schema.
test('the shipped EntityRevive callback consumes the server response and makes the player stand', t => {
  const s = setup(t); s.kill(); s.reply(1);
  const packet = s.own(115)[0]; assert.ok(packet, 'server sends EntityRevive');
  const filename = path.resolve(__dirname, '../../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-RULH24N7.js');
  const source = fs.readFileSync(filename, 'utf8'), ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'module' });
  const functions = ast.body.filter(n => n.type === 'FunctionDeclaration');
  const decoder = functions.find(n => source.slice(n.start, n.end).includes('decodeURIComponent'));
  const declarations = functions.map(n => source.slice(n.start, n.end)).join('\n');
  const decode = vm.runInNewContext(declarations + ';' + decoder.id.name);
  let callback;
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'CallExpression' && node.arguments[1]?.type === 'ArrowFunctionExpression') {
      const member = node.arguments[0];
      const property = member?.property;
      if (member?.type === 'MemberExpression' && property?.type === 'CallExpression'
        && property.callee.name === decoder.id.name && decode(property.arguments[0].value) === 'EntityRevive') callback = node.arguments[1];
    }
    for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(visit); else if (value && typeof value === 'object') visit(value);
  }
  visit(ast); assert.ok(callback, 'found unchanged client EntityRevive handler');
  const character = { isSelf: true, dead: true, revive(x, y, hp) { Object.assign(this, { x, y, hp, dead: false }); } };
  const client = { scene: { chars: new Map([[s.ws.role.id, character]]), snapCamera() {} }, nowMs: 10,
    attr: { hp: 0 }, b3: { emit() {} } };
  const receive = vm.runInNewContext(declarations + ';(' + source.slice(callback.start, callback.end) + ')', client);
  let offset = 0;
  receive({ u32() { const n = packet.body.readUInt32BE(offset); offset += 4; return n; },
    i16() { const n = packet.body.readInt16BE(offset); offset += 2; return n; },
    i32() { const n = packet.body.readInt32BE(offset); offset += 4; return n; } });
  assert.equal(offset, packet.body.length); assert.equal(character.dead, false);
  assert.equal(character.hp, s.game.stats(s.ws.role).hp);
  assert.equal(client.attr.hp, character.hp);
});
