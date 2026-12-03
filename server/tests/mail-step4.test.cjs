const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { WebSocket, WebSocketServer } = require('ws');
const { World } = require('../src/world/world.cjs');
const { Writer, frames } = require('../src/network/codec.cjs');

function frame(id, body = Buffer.alloc(0)) {
  const packet = Buffer.alloc(6 + body.length);
  packet.writeUInt16BE(packet.length); packet.writeInt32BE(id, 2); body.copy(packet, 6);
  return packet;
}

class Reader {
  constructor(body) { this.body = body; this.offset = 0; }
  get left() { return this.body.length - this.offset; }
  number(method, bytes) {
    assert.ok(this.left >= bytes, 'response contains the required field');
    const value = this.body[method](this.offset); this.offset += bytes; return value;
  }
  u8() { return this.number('readUInt8', 1); }
  u16() { return this.number('readUInt16BE', 2); }
  i32() { return this.number('readInt32BE', 4); }
  str() {
    const length = this.u16(); assert.ok(this.left >= length);
    const value = this.body.toString('utf8', this.offset, this.offset + length);
    this.offset += length; return value;
  }
}

function result(body) {
  const r = new Reader(body), value = {
    op: r.u8(), code: r.u8(), id: r.i32(), done: r.u16(), left: r.u16(), total: r.u16(),
    unread: r.u16(), gifts: r.u16(), row: r.u8(),
  };
  assert.equal(r.left, 0); return value;
}

function page(body) {
  const r = new Reader(body), value = {
    page: r.u16(), pages: r.u16(), total: r.u16(), unread: r.u16(), gifts: r.u16(), rows: [],
  };
  for (let n = r.u8(); n > 0; n--) {
    value.rows.push({ id: r.i32(), flags: r.u8(), from: r.str(), title: r.str(), at: r.number('readUInt32BE', 4),
      exp: r.number('readUInt32BE', 4), item: r.i32() });
  }
  assert.equal(r.left, 0); return value;
}

function detail(body) {
  const r = new Reader(body), value = { id: r.i32(), flags: r.u8(), from: r.str(), title: r.str(), body: r.str(),
    at: r.number('readUInt32BE', 4), exp: r.number('readUInt32BE', 4), copper: r.number('readDoubleBE', 8),
    gold: r.i32(), locked: r.i32(), expGift: r.number('readDoubleBE', 8), got: r.u8(), items: [] };
  for (let n = r.u8(); n > 0; n--) value.items.push({ id: r.i32(), count: r.i32(), bind: r.u8() });
  value.zhenqi = r.i32(); value.instanceCount = r.u8(); value.hoursCount = r.u8(); value.gotLines = r.u16();
  assert.equal(r.left, 0); return value;
}

function packetOf(events, id) {
  const packet = events.find(event => event.id === id);
  assert.ok(packet, `response packet ${id} received`); return packet;
}

async function harness(t, { copper = 100, gold = 50, slots = [] } = {}) {
  const role = {
    id: 910004, name: 'MailStep4', party: 1, level: 30, scene: 20001, x: 90, y: 94,
    copper, wallet: { gold, locked: 0 },
    inventory: { pages: 1, originalCatalogVersion: 1, slots: structuredClone(slots) },
    combat: { hp: 1000, mp: 500, buffs: {}, cooldowns: {}, castUntil: 0 },
  };
  const clients = new Set(), saves = [], failures = [], warnings = [], sockets = [];
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  const send = (ws, id, write) => { const w = new Writer(); write(w); ws.send(frame(id, w.bytes())); };
  const game = require('../src/gameplay/gameplay.cjs')({
    send, clients, roles: () => [role], world: new World({ enter() {}, leave() {} }),
    trainingDummy: false, save: () => saves.push(structuredClone(role)),
  });
  const mockedWarn = t.mock.method(console, 'warn', (...args) => warnings.push(args.join(' ')));
  const attach = ws => {
    ws.role = role; ws.ready = true; clients.add(ws);
    ws.on('message', bytes => {
      try { for (const packet of frames(bytes)) game.handle(ws, packet.id, packet.body);
      } catch (error) { failures.push(error); }
    });
  };
  server.on('connection', attach);
  game.init(role);
  if (!server.address()) await once(server, 'listening');
  async function connect() {
    const events = [];
    const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}`);
    socket.on('message', bytes => {
      try { for (const packet of frames(bytes)) events.push({ id: packet.id, body: packet.body, raw: Buffer.from(bytes) }); }
      catch (error) { failures.push(error); }
    });
    await once(socket, 'open');
    sockets.push(socket);
    return { socket, events };
  }
  const first = await connect();
  async function waitFor(predicate) {
    const end = Date.now() + 3000;
    while (!predicate()) {
      if (failures.length) throw failures[0];
      if (Date.now() >= end) assert.fail(`mail response timeout; received ${first.events.map(event => event.id)}`);
      await new Promise(resolve => setTimeout(resolve, 2));
    }
  }
  async function request(client, id, body = Buffer.alloc(0), responseId = 2424) {
    const begin = client.events.length;
    client.socket.send(frame(id, body));
    await waitFor(() => client.events.slice(begin).some(event => event.id === responseId));
    return client.events.slice(begin);
  }
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    for (const ws of server.clients) ws.terminate();
    game.effects.close(); game.jump.close();
    await new Promise(resolve => server.close(resolve));
    mockedWarn.mock.restore();
  });
  return {
    role, game, saves, warnings, first, connect, request, waitFor, clients, failures,
    issue: payload => game.mail.sendMail(role.id, { title: 'Thư Bước 4', sender: 'Hệ Thống', content: 'Kiểm thử', ...payload }),
  };
}

function mailIds(roles) {
  return roles.map(mail => mail.id);
}

test('Bước 4: nhân vật chết vẫn nhận được 2400 List qua WebSocket thật', async t => {
  const h = await harness(t); h.issue({ title: 'Danh sách chết' }); h.role.combat.hp = 0;
  const packets = await h.request(h.first, 2400, new Writer().u16(1).u8(8).bytes(), 2421);
  assert.ok(packets.some(packet => packet.id === 2420), 'summary is still sent');
  const listed = page(packetOf(packets, 2421).body);
  assert.equal(listed.total, 1); assert.equal(listed.rows.length, 1); assert.equal(listed.rows[0].title, 'Danh sách chết');
  assert.deepEqual(h.warnings, []);
});

test('Bước 4: nhân vật chết vẫn nhận được 2401 Read với Detail + Result', async t => {
  const h = await harness(t), mail = h.issue({ items: [{ id: 2002, count: 1 }] }); h.role.combat.hp = 0;
  const packets = await h.request(h.first, 2401, new Writer().i32(mail.id).bytes(), 2424);
  const d = detail(packetOf(packets, 2422).body), r = result(packetOf(packets, 2424).body);
  assert.equal(d.id, mail.id); assert.equal(d.items[0].id, 2002); assert.equal(d.gotLines, 0);
  assert.equal(r.op, 5); assert.equal(r.code, 0); assert.equal(r.id, mail.id); assert.equal(mail.read, true);
  assert.deepEqual(h.warnings, []);
});

test('Bước 4: nhân vật chết bị từ chối 2402 và ghi đúng cảnh báo death-state', async t => {
  const h = await harness(t), mail = h.issue({ copper: 10 }); h.role.combat.hp = 0;
  const begin = h.first.events.length;
  h.first.socket.send(frame(2402, new Writer().i32(mail.id).bytes()));
  await h.waitFor(() => h.warnings.length === 1
    && h.first.events.slice(begin).some(packet => packet.id === 112 && packet.body.readUInt8(0) === 1));
  const packets = h.first.events.slice(begin);
  assert.ok(packets.some(packet => packet.id === 112 && packet.body.readUInt8(0) === 1));
  assert.deepEqual(h.warnings, [`[death-state] rejected packet=2402 role=${h.role.id}`]);
  assert.equal(mail.claimed, false); assert.equal(h.role.copper, 100);
  assert.equal(packets.some(packet => packet.id === 2424), false);
});

test('Bước 4: ClaimAll ba thư rollback toàn bộ khi grant giữa thư thứ hai thất bại', async t => {
  const h = await harness(t);
  const first = h.issue({ items: [{ id: 2002, count: 1 }], copper: 7 });
  const second = h.issue({ items: [{ id: 2003, count: 1 }, { id: 2011, count: 1 }], gold: 9 });
  const third = h.issue({ items: [{ id: 2012, count: 1 }], copper: 11 });
  const before = structuredClone(h.role); h.saves.length = 0;
  const originalGrant = h.game.inventory.grant; let calls = 0;
  h.game.inventory.grant = (role, id, count) => {
    calls++;
    const ok = originalGrant(role, id, count);
    return calls === 3 ? false : ok;
  };
  const packets = await h.request(h.first, 2403, Buffer.alloc(0), 2424), r = result(packetOf(packets, 2424).body);
  assert.equal(r.op, 2); assert.equal(r.code, 3); assert.equal(r.done, 0);
  assert.equal(calls, 3, 'first item and both items from the second mail were attempted');
  assert.deepEqual(h.role, before); assert.equal(h.saves.length, 0);
  assert.equal(first.claimed, false); assert.equal(second.claimed, false); assert.equal(third.claimed, false);
  assert.equal(h.role.inventory.slots.length, 0); assert.equal(h.role.copper, 100); assert.equal(h.role.wallet.gold, 50);
});

test('Bước 4: ClaimMany with 101 distinct mail IDs is rejected before transaction', async t => {
  const h = await harness(t), mails = [];
  for (let index = 0; index < 101; index++) mails.push(h.issue({ title: `Mail ${index}`, copper: 1 }));
  const before = structuredClone(h.role); h.saves.length = 0;
  let transactions = 0; const originalTransaction = h.game.inventory.transaction;
  h.game.inventory.transaction = (...args) => { transactions++; return originalTransaction(...args); };
  const bodyWriter = new Writer().u8(mails.length); for (const mail of mails) bodyWriter.i32(mail.id);
  const packets = await h.request(h.first, 2408, bodyWriter.bytes(), 2424), r = result(packetOf(packets, 2424).body);
  assert.equal(r.op, 8); assert.equal(r.code, 6); assert.equal(r.done, 0); assert.equal(transactions, 0);
  assert.deepEqual(h.role, before); assert.equal(h.saves.length, 0); assert.equal(h.role.mailbox.length, 101);
});

test('Bước 4: two separate WebSocket sends race one claim to one success and one Gone', async t => {
  const h = await harness(t), mail = h.issue({ items: [{ id: 2002, count: 1 }], copper: 2, gold: 3 });
  const second = await h.connect(); h.first.events.length = 0; second.events.length = 0;
  const body = new Writer().i32(mail.id).bytes();
  h.first.socket.send(frame(2402, body));
  second.socket.send(frame(2402, body));
  await h.waitFor(() => h.first.events.some(packet => packet.id === 2424) && second.events.some(packet => packet.id === 2424));
  const codes = [result(packetOf(h.first.events, 2424).body).code, result(packetOf(second.events, 2424).body).code].sort((a, b) => a - b);
  assert.deepEqual(codes, [0, 1]); assert.equal(h.role.inventory.slots.filter(item => item.id === 2002).reduce((sum, item) => sum + item.count, 0), 1);
  assert.equal(h.role.copper, 102); assert.equal(h.role.wallet.gold, 53); assert.ok(mail.claimed);
});

test('Bước 4: exact signed-i32 currency boundary is accepted while the next value is rejected', async t => {
  const h = await harness(t); h.first.events.length = 0; h.saves.length = 0;
  for (const key of ['copper', 'gold']) {
    const before = structuredClone(h.role), saves = h.saves.length;
    assert.throws(() => h.issue({ [key]: 2147483648 }), /Invalid mail (copper|gold) amount/);
    assert.deepEqual(h.role, before); assert.equal(h.saves.length, saves);
  }
  const mail = h.issue({ copper: 2147483647, gold: 2147483647 });
  assert.equal(mail.copper, 2147483647); assert.equal(mail.gold, 2147483647); assert.equal(h.role.mailbox.length, 1);
});

