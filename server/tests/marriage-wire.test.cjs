'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const acorn = require('acorn');
const { WebSocket, WebSocketServer } = require('ws');
const { Writer, frames } = require('../src/network/codec.cjs');
const { World } = require('../src/world/world.cjs');

const COUPLE_SKILLS = [6001, 6002, 6003, 6004];
const bytes = build => { const w = new Writer(); build?.(w); return w.bytes(); };
function frame(id, body = Buffer.alloc(0)) {
  const raw = Buffer.alloc(body.length + 6);
  raw.writeUInt16BE(raw.length); raw.writeInt32BE(id, 2); body.copy(raw, 6);
  return raw;
}
class Reader {
  constructor(body) { this.body = body; this.offset = 0; }
  get left() { return this.body.length - this.offset; }
  number(method, size) {
    assert.ok(this.left >= size, 'shipped parser must not read past the payload');
    const value = this.body[method](this.offset); this.offset += size; return value;
  }
  u8() { return this.number('readUInt8', 1); }
  u16() { return this.number('readUInt16BE', 2); }
  i32() { return this.number('readInt32BE', 4); }
  f64() { return this.number('readDoubleBE', 8); }
  str() {
    const size = this.u16(); assert.ok(this.left >= size, 'complete UTF-8 string');
    const value = this.body.toString('utf8', this.offset, this.offset + size);
    this.offset += size; return value;
  }
}

// Execute the original shipped parsers, including their unchanged string
// decoder. No copied or rewritten marriage schema can hide a wire mismatch.
let parsers;
function shippedParsers() {
  if (parsers) return parsers;
  const filename = path.resolve(__dirname,
    '../../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-NDEAGGZK.js');
  const source = fs.readFileSync(filename, 'utf8');
  const ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'module' });
  const functions = ['a', 'b', 'h', 'N', 'I'].map(name => {
    const node = ast.body.find(n => n.type === 'FunctionDeclaration' && n.id.name === name);
    assert.ok(node, 'shipped marriage parser/decoder ' + name);
    return source.slice(node.start, node.end);
  }).join('\n');
  parsers = vm.runInNewContext(functions + '\n({ self:h, info:N, jade:I })');
  return parsers;
}
function clientParse(kind, body) {
  const reader = new Reader(body), value = shippedParsers()[kind](reader);
  assert.equal(reader.left, 0, 'shipped client consumes the entire ' + kind + ' payload');
  return JSON.parse(JSON.stringify(value));
}
function identity(reader) {
  return { id: reader.i32(), head: reader.u8(), name: reader.str(),
    level: reader.u16(), guild: reader.str(), party: reader.u8() };
}
function target(body) {
  const r = new Reader(body), value = identity(r); assert.equal(r.left, 0); return value;
}
function proposal(body) {
  const r = new Reader(body), value = identity(r);
  value.jade = JSON.parse(JSON.stringify(shippedParsers().jade(r)));
  value.seconds = r.u16(); assert.equal(r.left, 0); return value;
}
function notice(body) {
  const r = new Reader(body), value = { type: r.u8(), text: r.str() };
  assert.equal(r.left, 0); return value;
}
const packetOf = (events, id) => {
  const packet = events.findLast(p => p.id === id); assert.ok(packet, 'received packet ' + id); return packet;
};
const assets = role => structuredClone({ copper: role.copper, wallet: role.wallet, inventory: role.inventory });

// Three real sockets feed the production gameplay dispatcher. No app process,
// persisted state, fixed port, database, or external server is involved.
async function harness(t) {
  const records = [0, 1, 2].map(index => ({
    id: 820001 + index, name: ['An thử', 'Bình thử', 'Chi thử'][index],
    sex: index === 1 ? 1 : 0, level: 30 + index, party: 1, head: 10 + index,
    guild: 'Bang thử', scene: 20001, x: 90 + index, y: 94, exp: 1234 + index,
    points: [1 + index, 2, 3, 4], copper: 3000000,
    wallet: { gold: 50, locked: 7 }, known: { 123: { level: 3, slot: 0 } },
    inventory: { pages: 1, originalCatalogVersion: 1, slots: [{ slot: 100, id: 2001, count: 2, bind: false }] },
    combat: { hp: 1000, mp: 500, pp: 100, buffs: {}, cooldowns: {}, castUntil: 0 },
  }));
  const clients = new Set(), connections = [], faults = [], saves = [];
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  const send = (ws, id, build) => ws.send(frame(id, bytes(build)));
  const game = require('../src/gameplay/gameplay.cjs')({
    send, clients, roles: () => records, save: () => saves.push(structuredClone(records)),
    world: new World({ enter() {}, leave() {} }),
    scenes: new Map([[20001, { name: 'Thành thử' }]]), trainingDummy: false,
  });
  records.forEach(role => game.init(role));
  t.after(async () => {
    game.marriage.close(); game.trade.close(); game.effects.close(); game.jump.close();
    for (const c of connections) c.socket?.terminate();
    for (const ws of server.clients) ws.terminate();
    await new Promise(resolve => server.close(resolve));
    assert.deepEqual(faults, [], 'all requests pass the production dispatcher without throwing');
  });
  server.on('connection', ws => {
    const connection = connections.find(c => !c.peer);
    connection.peer = ws; ws.role = connection.role; ws.ready = true; clients.add(ws);
    ws.on('message', raw => {
      try {
        for (const packet of frames(raw)) {
          assert.equal(game.handle(ws, packet.id, packet.body), true, 'dispatcher handles marriage request ' + packet.id);
        }
      } catch (error) { faults.push(error); }
    });
    ws.on('close', () => {
      game.trade.onDisconnect(ws); game.marriage.onDisconnect(ws); clients.delete(ws);
    });
    ws.on('error', error => faults.push(error));
  });
  const waitFor = async (predicate, label = 'marriage response') => {
    const deadline = Date.now() + 3000;
    while (!predicate()) {
      if (faults.length) throw faults[0];
      if (Date.now() >= deadline) assert.fail('timed out waiting for ' + label);
      await new Promise(resolve => setTimeout(resolve, 2));
    }
  };
  if (!server.address()) await once(server, 'listening');
  async function connect(role) {
    const c = { role, events: [] }; connections.push(c);
    c.socket = new WebSocket(`ws://127.0.0.1:${server.address().port}`);
    c.socket.on('message', raw => {
      try {
        for (const packet of frames(raw)) {
          assert.equal(raw.readUInt16BE(0), raw.length, 'response frame length is exact');
          c.events.push({ id: packet.id, body: Buffer.from(packet.body) });
        }
      } catch (error) { faults.push(error); }
    });
    c.socket.on('error', error => faults.push(error));
    await once(c.socket, 'open'); await waitFor(() => c.peer, 'server connection');
    return c;
  }
  const [a, b, c] = [await connect(records[0]), await connect(records[1]), await connect(records[2])];
  async function exchange(actor, id, build, receiver = actor, responseId = 112) {
    const start = receiver.events.length;
    actor.socket.send(frame(id, bytes(build)));
    await waitFor(() => receiver.events.slice(start).some(p => p.id === responseId), 'packet ' + responseId);
    return receiver.events.slice(start);
  }
  const propose = (from = a, to = b, jade = 0) =>
    exchange(from, 885, w => w.i32(to.role.id).i32(jade), to, 886);
  async function marry(from = a, to = b, jade = 0) {
    await propose(from, to, jade);
    const aStart = from.events.length;
    const result = await exchange(to, 887, w => w.i32(from.role.id).i32(jade).u8(1), to, 898);
    await waitFor(() => from.events.slice(aStart).some(p => p.id === 898), 'both marriage snapshots');
    return result;
  }
  saves.length = 0;
  return { game, a, b, c, records, clients, saves, faults, waitFor, exchange, propose, marry, connect };
}

test('marriage wire: 880 opens the target panel with exact identity fields', async t => {
  const s = await harness(t), before = s.records.map(assets);
  const events = await s.exchange(s.a, 880, w => w.i32(s.b.role.id), s.a, 881);
  assert.deepEqual(target(packetOf(events, 881).body), {
    id: s.b.role.id, head: 11, name: 'Bình thử', level: 31, guild: 'Bang thử', party: 1,
  });
  assert.deepEqual(s.records.map(assets), before); assert.equal(s.saves.length, 0);
  const error = await s.exchange(s.a, 880, w => w.i32(s.a.role.id));
  assert.match(notice(packetOf(error, 112).body).text, /chính mình/);
  assert.equal(error.some(p => p.id === 881), false);
});

test('marriage wire: 885 sends 886 and 887 acceptance saves one reciprocal marriage', async t => {
  const s = await harness(t), before = s.records.map(assets), jade = 4321;
  const invitation = proposal(packetOf(await s.propose(s.a, s.b, jade), 886).body);
  assert.deepEqual(invitation, { id: s.a.role.id, head: 10, name: 'An thử', level: 30,
    guild: 'Bang thử', party: 1, jade: { id: jade, skill1: 0, skill2: 0, good1: 0, good2: 0 }, seconds: 60 });
  const events = await s.exchange(s.b, 887, w => w.i32(s.a.role.id).i32(jade).u8(1), s.b, 898);
  await s.waitFor(() => s.a.events.some(p => p.id === 898));
  assert.equal(s.a.role.spouse.id, s.b.role.id); assert.equal(s.b.role.spouse.id, s.a.role.id);
  assert.equal(s.a.role.spouse.marriedAt, s.b.role.spouse.marriedAt);
  assert.ok(s.a.role.spouse.marriedAt > 0); assert.equal(s.saves.length, 1);
  assert.equal(s.saves[0][0].spouse.id, s.b.role.id); assert.equal(s.saves[0][1].spouse.id, s.a.role.id);
  for (const [self, other] of [[s.a, s.b], [s.b, s.a]]) {
    const state = clientParse('self', packetOf(self.events, 898).body);
    assert.equal(state.spouseId, other.role.id); assert.equal(state.spouseName, other.role.name);
    assert.equal(state.jade, jade); assert.equal(state.showJade, jade); assert.equal(state.flags, 3);
    assert.equal(state.husbandName, s.a.role.name); assert.equal(state.wifeName, s.b.role.name);
    assert.equal(state.marriedAt, self.role.spouse.marriedAt); assert.equal(state.head, other.role.head);
    assert.deepEqual(state.skills, COUPLE_SKILLS);
    for (const id of COUPLE_SKILLS) assert.deepEqual(self.role.known[id], { level: 1, slot: 0 });
    assert.deepEqual(self.role.known[123], { level: 3, slot: 0 });
    assert.equal(self.events.filter(p => p.id === 888).length, 1);
  }
  const success = new Reader(packetOf(events, 888).body);
  assert.equal(success.u8(), 10); assert.equal(success.str(), s.a.role.name);
  assert.equal(success.u8(), 11); assert.equal(success.left, 0);
  assert.deepEqual(s.records.map(assets), before, 'Phase 5.1 marriage does not charge money or grant items');
  const saved = structuredClone(s.records);
  const replay = await s.exchange(s.b, 887, w => w.i32(s.a.role.id).i32(jade).u8(1));
  assert.match(notice(packetOf(replay, 112).body).text, /hết hạn|không hợp lệ/);
  assert.deepEqual(s.records, saved); assert.equal(s.saves.length, 1);
});

test('marriage wire: 887 rejection notifies both players and consumes the proposal', async t => {
  const s = await harness(t), before = structuredClone(s.records);
  await s.propose(s.a, s.b, 42);
  const start = s.a.events.length;
  const rejected = await s.exchange(s.b, 887, w => w.i32(s.a.role.id).i32(42).u8(0));
  assert.match(notice(packetOf(rejected, 112).body).text, /từ chối/);
  await s.waitFor(() => s.a.events.slice(start).some(p => p.id === 112 && /từ chối/.test(notice(p.body).text)));
  await s.exchange(s.b, 887, w => w.i32(s.a.role.id).i32(42).u8(1));
  assert.deepEqual(s.records, before); assert.equal(s.saves.length, 0);
  assert.equal(s.a.events.some(p => p.id === 888), false); assert.equal(s.b.events.some(p => p.id === 888), false);
});

test('marriage wire: 889 returns full spouse info and self state through the shipped parsers', async t => {
  const s = await harness(t); await s.marry(s.a, s.b, 321);
  const events = await s.exchange(s.a, 889, undefined, s.a, 898);
  const value = clientParse('info', packetOf(events, 890).body), other = s.b.role;
  assert.equal(value.jade, 321); assert.equal(value.tag, 2);
  assert.equal(value.spouse.id, other.id); assert.equal(value.spouse.name, other.name);
  assert.equal(value.spouse.level, other.level); assert.equal(value.spouse.party, other.party);
  assert.equal(value.spouse.head, other.head); assert.equal(value.spouse.guild, 'Bang thử');
  assert.equal(value.spouse.spouseName, s.a.role.name); assert.equal(value.spouse.exp, other.exp);
  assert.ok(value.spouse.expNeed > 0); assert.deepEqual(value.spouse.points, other.points);
  assert.equal(value.spouse.hp, other.combat.hp); assert.equal(value.spouse.maxHp, s.game.stats(other).hp);
  assert.equal(value.spouse.atk, s.game.stats(other).atk); assert.equal(value.spouse.def, s.game.stats(other).def);
  assert.equal(value.spouse.crit, s.game.stats(other).crit); assert.equal(value.spouse.dodge, s.game.stats(other).dodge);
  assert.equal(value.spouse.showJade, 321); assert.equal(value.spouse.sceneId, 20001);
  assert.equal(value.spouse.sceneName, 'Thành thử');
  const state = clientParse('self', packetOf(s.a.events, 898).body);
  assert.equal(state.spouseId, other.id); assert.deepEqual(state.skills, COUPLE_SKILLS);
});

test('marriage wire: 889 sends complete empty payloads for an unmarried player', async t => {
  const s = await harness(t), events = await s.exchange(s.a, 889, undefined, s.a, 898);
  const info = packetOf(events, 890).body, state = packetOf(events, 898).body;
  assert.equal(info.length, 5); assert.deepEqual(clientParse('info', info), { jade: 0, tag: 0, spouse: null });
  assert.equal(state.length, 37);
  assert.deepEqual(clientParse('self', state), { spouseId: 0, spouseName: '', jade: 0, showJade: 0,
    favor: 0, flags: 0, cooldownMs: 0, skills: [], husbandName: '', wifeName: '', marriedAt: 0, head: 0 });
});

test('marriage wire: 895 mode 0 divorces immediately and clears skills for both players', async t => {
  const s = await harness(t); await s.marry();
  const before = s.records.map(assets), start = s.b.events.length;
  s.a.role.combat.buffs[6003] = { until: Date.now() + 60000 };
  s.b.role.combat.buffs[6003] = { until: Date.now() + 60000 };
  const events = await s.exchange(s.a, 895, w => w.u8(0), s.a, 898);
  await s.waitFor(() => s.b.events.slice(start).some(p => p.id === 898));
  for (const player of [s.a, s.b]) {
    assert.equal(player.role.spouse, undefined);
    for (const id of COUPLE_SKILLS) assert.equal(player.role.known[id], undefined);
    assert.equal(player.role.combat.buffs[6003], undefined);
    assert.deepEqual(player.role.known[123], { level: 3, slot: 0 });
    assert.deepEqual(packetOf(player.events, 896).body, Buffer.from([0]));
    assert.equal(clientParse('self', packetOf(player.events, 898).body).spouseId, 0);
    assert.deepEqual(clientParse('self', packetOf(player.events, 898).body).skills, []);
  }
  assert.deepEqual(packetOf(events, 896).body, Buffer.from([0]));
  assert.equal(s.saves.length, 2); assert.deepEqual(s.records.map(assets), before);
  assert.equal(s.saves.at(-1)[0].spouse, undefined); assert.equal(s.saves.at(-1)[1].spouse, undefined);
});

test('marriage wire: 895 mode 1 charges exactly 2,000,000 copper once', async t => {
  const s = await harness(t); await s.marry();
  const beforeA = assets(s.a.role), beforeB = assets(s.b.role);
  await s.exchange(s.a, 895, w => w.u8(1), s.a, 898);
  assert.equal(s.a.role.copper, beforeA.copper - 2000000);
  assert.deepEqual(s.a.role.wallet, beforeA.wallet); assert.deepEqual(s.a.role.inventory, beforeA.inventory);
  assert.deepEqual(assets(s.b.role), beforeB); assert.equal(s.a.role.spouse, undefined);
  assert.equal(s.b.role.spouse, undefined); assert.equal(s.saves.length, 2);
  assert.equal(s.saves.at(-1)[0].copper, beforeA.copper - 2000000);
  await s.exchange(s.a, 895, w => w.u8(1));
  assert.equal(s.a.role.copper, beforeA.copper - 2000000); assert.equal(s.saves.length, 2);
});

test('marriage wire: forced divorce with insufficient funds preserves both roles', async t => {
  const s = await harness(t); await s.marry(); s.a.role.copper = 1999999;
  const before = structuredClone(s.records), start = s.a.events.length;
  const events = await s.exchange(s.a, 895, w => w.u8(1));
  assert.match(notice(packetOf(events, 112).body).text, /2\.000\.000/);
  assert.deepEqual(s.records, before); assert.equal(s.saves.length, 1);
  assert.equal(s.a.events.slice(start).some(p => p.id === 896 || p.id === 898), false);
});

test('marriage wire: two proposals racing for one recipient create only one marriage', async t => {
  const s = await harness(t); await s.propose(s.a, s.b, 10); await s.propose(s.c, s.b, 20);
  const start = s.b.events.length;
  s.b.socket.send(Buffer.concat([
    frame(887, bytes(w => w.i32(s.a.role.id).i32(10).u8(1))),
    frame(887, bytes(w => w.i32(s.c.role.id).i32(20).u8(1))),
  ]));
  await s.waitFor(() => s.b.events.slice(start).some(p => p.id === 112 && /hết hạn|không hợp lệ/.test(notice(p.body).text)));
  assert.equal(s.a.role.spouse.id, s.b.role.id); assert.equal(s.b.role.spouse.id, s.a.role.id);
  assert.equal(s.c.role.spouse, undefined); assert.equal(s.saves.length, 1);
  assert.equal(s.b.events.filter(p => p.id === 888).length, 1);
  assert.equal(s.c.events.some(p => p.id === 888), false);
  for (const id of COUPLE_SKILLS) assert.equal(s.c.role.known[id], undefined);
});

test('marriage wire: malformed payloads and invalid answers do not consume a valid proposal', async t => {
  const s = await harness(t); await s.propose(s.a, s.b, 99);
  const before = structuredClone(s.records);
  for (const [id, size] of [[880, 4], [885, 8], [887, 9], [889, 0], [895, 1]]) {
    for (const length of [...new Set([Math.max(0, size - 1), size + 1])]) {
      if (length === size) continue;
      const start = s.b.events.length;
      s.b.socket.send(frame(id, Buffer.alloc(length)));
      await s.waitFor(() => s.b.events.slice(start).some(p => p.id === 112));
      assert.match(notice(packetOf(s.b.events.slice(start), 112).body).text, /Độ dài packet/);
    }
  }
  const invalid = await s.exchange(s.b, 887, w => w.i32(s.a.role.id).i32(99).u8(2));
  assert.match(notice(packetOf(invalid, 112).body).text, /không hợp lệ/);
  assert.deepEqual(s.records, before); assert.equal(s.saves.length, 0);
  await s.exchange(s.b, 887, w => w.i32(s.a.role.id).i32(99).u8(1), s.b, 898);
  assert.equal(s.a.role.spouse.id, s.b.role.id); assert.equal(s.saves.length, 1);
});

test('marriage wire: mismatched jade cannot accept or reject another pending proposal', async t => {
  const s = await harness(t); await s.propose(s.a, s.b, 700);
  for (const answer of [1, 0]) {
    const events = await s.exchange(s.b, 887, w => w.i32(s.a.role.id).i32(701).u8(answer));
    assert.match(notice(packetOf(events, 112).body).text, /không hợp lệ|hết hạn|Không có lời cầu hôn/);
    assert.equal(s.a.role.spouse, undefined); assert.equal(s.b.role.spouse, undefined);
  }
  assert.equal(s.saves.length, 0);
  await s.exchange(s.b, 887, w => w.i32(s.a.role.id).i32(700).u8(1), s.b, 898);
  assert.equal(s.b.role.spouse.jadeId, 700); assert.equal(s.saves.length, 1);
});

test('marriage wire: disconnect cancels a proposal and reconnect cannot revive it', async t => {
  const s = await harness(t); await s.propose(s.a, s.b, 77);
  const start = s.b.events.length;
  s.a.socket.close(); await once(s.a.socket, 'close');
  await s.waitFor(() => s.b.events.slice(start).some(p => p.id === 112 && /ngắt kết nối/.test(notice(p.body).text)));
  const replacement = await s.connect(s.a.role);
  const rejected = await s.exchange(s.b, 887, w => w.i32(replacement.role.id).i32(77).u8(1));
  assert.match(notice(packetOf(rejected, 112).body).text, /hết hạn|không hợp lệ/);
  assert.equal(s.a.role.spouse, undefined); assert.equal(s.b.role.spouse, undefined); assert.equal(s.saves.length, 0);
  await s.propose(replacement, s.b, 77);
  await s.exchange(s.b, 887, w => w.i32(replacement.role.id).i32(77).u8(1), s.b, 898);
  const mark = s.b.events.length;
  replacement.socket.close(); await once(replacement.socket, 'close');
  await s.waitFor(() => s.b.events.slice(mark).some(p => p.id === 898));
  const offline = clientParse('self', packetOf(s.b.events.slice(mark), 898).body);
  assert.equal(offline.spouseId, s.a.role.id); assert.equal(offline.flags & 1, 0);
  assert.equal(s.b.role.spouse.id, s.a.role.id, 'disconnect preserves the committed relationship');
});
