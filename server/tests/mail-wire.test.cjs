const { test } = require('node:test');
const assert = require('node:assert/strict');
const createMail = require('../src/gameplay/mail.cjs');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const acorn = require('acorn');
const { WebSocket, WebSocketServer } = require('ws');
const { World } = require('../src/world/world.cjs');
const { Writer, frames } = require('../src/network/codec.cjs');

// Actual sockets and the production gameplay dispatcher; no app process,
// checkpoint, production state file, or fixed port is involved in these tests.
function frame(id, body = Buffer.alloc(0)) {
  const output = Buffer.alloc(6 + body.length);
  output.writeUInt16BE(output.length); output.writeInt32BE(id, 2); body.copy(output, 6);
  return output;
}

class Reader {
  constructor(bytes) { this.bytes = bytes; this.offset = 0; this.failed = false; }
  get left() { return this.bytes.length - this.offset; }
  number(method, length) {
    assert.ok(this.left >= length, 'packet has enough bytes');
    const value = this.bytes[method](this.offset); this.offset += length; return value;
  }
  u8() { return this.number('readUInt8', 1); }
  u16() { return this.number('readUInt16BE', 2); }
  i32() { return this.number('readInt32BE', 4); }
  u32() { return this.number('readUInt32BE', 4); }
  f64() { return this.number('readDoubleBE', 8); }
  str() {
    const length = this.u16(); assert.ok(this.left >= length);
    const value = this.bytes.toString('utf8', this.offset, this.offset + length); this.offset += length; return value;
  }
}

function result(bytes) {
  const r = new Reader(bytes), value = { op: r.u8(), code: r.u8(), id: r.i32(), done: r.u16(),
    left: r.u16(), total: r.u16(), unread: r.u16(), gifts: r.u16(), row: r.u8() };
  assert.equal(r.left, 0); return value;
}

function summary(bytes) {
  const r = new Reader(bytes), value = { total: r.u16(), unread: r.u16(), gifts: r.u16(),
    flags: r.u8(), rows: r.u8(), boxMax: r.u16() };
  assert.equal(r.left, 0); return value;
}

function page(bytes) {
  const r = new Reader(bytes), value = { page: r.u16(), pages: r.u16(), total: r.u16(), unread: r.u16(), gifts: r.u16(), rows: [] };
  const count = r.u8();
  for (let n = 0; n < count; n++) value.rows.push({ id: r.i32(), flags: r.u8(), from: r.str(), title: r.str(), at: r.u32(), exp: r.u32(), item: r.i32() });
  assert.equal(r.left, 0); return value;
}

function detail(bytes) {
  const r = new Reader(bytes), value = { id: r.i32(), flags: r.u8(), from: r.str(), title: r.str(), body: r.str(),
    at: r.u32(), exp: r.u32(), copper: r.f64(), gold: r.i32(), locked: r.i32(), expGift: r.f64(), got: r.u8(), items: [] };
  const count = r.u8();
  for (let n = 0; n < count; n++) value.items.push({ id: r.i32(), count: r.i32(), bind: r.u8() !== 0 });
  value.tailOffset = r.offset;
  value.zhenqi = r.i32(); value.instanceCount = r.u8(); value.hoursCount = r.u8(); value.gotLines = r.u16();
  assert.equal(r.left, 0); return value;
}

// Extract unchanged decoder functions from the actual shipped client. Only
// DOM/controller code is excluded. Phase 1b has no item instance tail extension.
let clientParsers;
function originalClientParsers() {
  if (clientParsers) return clientParsers;
  const filename = path.resolve(__dirname, '../../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-D4TFO44D.js');
  const source = fs.readFileSync(filename, 'utf8'), ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'module' });
  const names = ['a', 'b', 'at', 'mt', 'pt', 'ut'];
  const functions = names.map(name => {
    const node = ast.body.find(node => node.type === 'FunctionDeclaration' && node.id.name === name);
    assert.ok(node, 'shipped client parser/decoder ' + name); return source.slice(node.start, node.end);
  }).join('\n');
  clientParsers = vm.runInNewContext(functions + '\n({ summary:at, page:mt, detail:pt, result:ut })', {
    c: reader => assert.equal(reader.left, 0, 'client sees no instance tail extension'),
    d: () => assert.fail('Phase 1b instance metadata must be absent'),
  });
  return clientParsers;
}

function clientParse(kind, bytes) {
  const reader = new Reader(bytes), value = originalClientParsers()[kind](reader);
  assert.equal(reader.left, 0, 'actual client parser consumes the whole payload');
  assert.equal(reader.failed, false);
  return JSON.parse(JSON.stringify(value));
}

async function harness(t, { slots = [], copper = 100, gold = 50 } = {}) {
  const role = { id: 810001, name: 'MailWire', party: 1, level: 30, scene: 20001, x: 90, y: 94,
    copper, wallet: { gold, locked: 0 }, inventory: { pages: 1, originalCatalogVersion: 1, slots: structuredClone(slots) },
    combat: { hp: 1000, mp: 500, buffs: {}, cooldowns: {}, castUntil: 0 } };
  const clients = new Set(), history = [], faults = [], saves = [], warnings = [];
  const saveControl = { calls: 0, failAt: 0, error: undefined };
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  let socket, peer;
  const send = (ws, id, callback) => { const w = new Writer(); callback(w); ws.send(frame(id, w.bytes())); };
  const game = require('../src/gameplay/gameplay.cjs')({ send, clients, save: () => {
    if (++saveControl.calls === saveControl.failAt) throw saveControl.error;
    saves.push(structuredClone(role));
  },
    world: new World({ enter() {}, leave() {} }), roles: () => [role], trainingDummy: false });
  t.mock.method(console, 'warn', (...parts) => warnings.push(parts.join(' ')));
  t.after(async () => {
    socket?.terminate(); for (const ws of server.clients) ws.terminate();
    game.effects.close(); game.jump.close();
    await new Promise(resolve => server.close(resolve));
  });
  assert.equal(typeof game.mail.handle, 'function', 'mail packet handler must exist');
  game.init(role);
  server.on('connection', ws => {
    peer = ws; ws.role = role; ws.ready = true; clients.add(ws);
    ws.on('message', bytes => {
      try { for (const packet of frames(bytes)) game.handle(ws, packet.id, packet.body); }
      catch (error) { faults.push(error); }
    });
  });
  if (!server.address()) await once(server, 'listening');
  socket = new WebSocket(`ws://127.0.0.1:${server.address().port}`);
  socket.on('message', bytes => {
    for (const packet of frames(bytes)) {
      assert.equal(bytes.readUInt16BE(0), bytes.length, 'response header totalLength is exact');
      history.push({ id: packet.id, body: packet.body, raw: Buffer.from(bytes) });
    }
  });
  await once(socket, 'open');
  const waitFor = async predicate => {
    const until = Date.now() + 2500;
    while (!predicate()) {
      if (faults.length) throw faults[0];
      if (Date.now() >= until) assert.fail('timed out waiting for mail response; ids=' + history.map(p => p.id));
      await new Promise(resolve => setTimeout(resolve, 2));
    }
  };
  const exchange = async (id, writer, responseId = id === 2400 ? 2421 : 2424) => {
    const begin = history.length, body = writer ? writer(new Writer()).bytes() : Buffer.alloc(0);
    socket.send(frame(id, body));
    await waitFor(() => history.slice(begin).some(packet => packet.id === responseId));
    return history.slice(begin);
  };
  const request = async (id, writer) => result((await exchange(id, writer)).find(packet => packet.id === 2424).body);
  return { game, role, get peer() { return peer; }, socket, history, saves, warnings, faults, waitFor, exchange, request,
    failSave: (error, offset = 1) => { saveControl.error = error; saveControl.failAt = saveControl.calls + offset; },
    issue: payload => game.mail.sendMail(role.id, { title: 'Quà thử', sender: 'Hệ Thống', content: 'Nội dung thử', ...payload }),
    count: id => role.inventory.slots.filter(item => item.id === id).reduce((sum, item) => sum + item.count, 0) };
}

function bag(size) { return Array.from({ length: size }, (_, index) => ({ slot: 100 + index, id: 2001, count: 1 })); }
const ids = (w, values) => { w.u8(values.length); for (const id of values) w.i32(id); return w; };
const packetOf = (packets, id) => { const packet = packets.find(p => p.id === id); assert.ok(packet, 'received packet ' + id); return packet; };

test('mail wire: exports the packet handler required by the gameplay dispatcher', () => {
  const mail = createMail({ send() {}, clients: new Set(), roles: () => [], save() {}, inventory: {} });
  assert.equal(typeof mail.handle, 'function');
});

test('mail wire: 2400 list sends big-endian page rows, summary and one-based pagination', async t => {
  const s = await harness(t), mail = s.issue({ items: [{ id: 2002, count: 2 }], copper: 20 });
  mail.time = 1700000000123;
  const packets = await s.exchange(2400, w => w.u16(1).u8(10)), bytes = packetOf(packets, 2421).body;
  const p = page(bytes);
  assert.deepEqual(p, { page: 1, pages: 1, total: 1, unread: 1, gifts: 1, rows: [
    { id: mail.id, flags: 10, from: 'Hệ Thống', title: 'Quà thử', at: 1700000000, exp: 1702592000, item: 2002 },
  ] });
  assert.deepEqual(clientParse('page', bytes), p);
  const sb = packetOf(packets, 2420).body, stats = summary(sb);
  assert.equal(stats.total, 1); assert.equal(stats.unread, 1); assert.equal(stats.gifts, 1);
  assert.ok(stats.rows > 0); assert.ok(stats.boxMax >= stats.total);
  assert.deepEqual(clientParse('summary', sb), stats);
  s.issue({ title: 'Thư 2' }); s.issue({ title: 'Thư 3' });
  const first = page(packetOf(await s.exchange(2400, w => w.u16(1).u8(2)), 2421).body);
  const second = page(packetOf(await s.exchange(2400, w => w.u16(2).u8(2)), 2421).body);
  assert.equal(first.pages, 2); assert.equal(second.pages, 2); assert.equal(first.rows.length, 2); assert.equal(second.rows.length, 1);
  assert.equal(new Set([...first.rows, ...second.rows].map(row => row.id)).size, 3);
});

test('mail wire: 2401 read sends Detail then Result, marks Read and saves synchronously', async t => {
  const s = await harness(t), mail = s.issue({ items: [{ id: 2002, count: 2 }], copper: 21, gold: 3 });
  mail.time = 1700000000123; s.saves.length = 0;
  const packets = await s.exchange(2401, w => w.i32(mail.id));
  assert.deepEqual(packets.filter(p => [2422, 2424].includes(p.id)).map(p => p.id), [2422, 2424]);
  const bytes = packetOf(packets, 2422).body, d = detail(bytes), r = result(packetOf(packets, 2424).body);
  assert.deepEqual({ ...d, tailOffset: undefined }, { id: mail.id, flags: 11, from: 'Hệ Thống', title: 'Quà thử', body: 'Nội dung thử',
    at: 1700000000, exp: 1702592000, copper: 21, gold: 3, locked: 0, expGift: 0, got: 0,
    // Inventory grants have bind=true by default; the preview must match.
    items: [{ id: 2002, count: 2, bind: true }], tailOffset: undefined, zhenqi: 0, instanceCount: 0, hoursCount: 0, gotLines: 0 });
  const parsed = clientParse('detail', bytes);
  assert.equal(parsed.id, mail.id); assert.equal(parsed.body, 'Nội dung thử'); assert.equal(parsed.gotLines, 0); assert.deepEqual(parsed.items, d.items);
  assert.deepEqual({ op: r.op, code: r.code, id: r.id, row: r.row }, { op: 5, code: 0, id: mail.id, row: 11 });
  assert.deepEqual(clientParse('result', packetOf(packets, 2424).body), r);
  assert.ok(mail.read); assert.equal(mail.flags & 1, 1); assert.ok(s.saves.some(saved => saved.mailbox[0].read && (saved.mailbox[0].flags & 1)));
});

test('mail wire: 2401 missing mail sends only Gone Result with op=5', async t => {
  const s = await harness(t), packets = await s.exchange(2401, w => w.i32(999));
  assert.equal(packets.some(p => p.id === 2422), false);
  const r = result(packetOf(packets, 2424).body); assert.equal(r.op, 5); assert.equal(r.code, 1); assert.equal(r.done, 0);
});

test('mail wire: 2402 claim grants all resources once and returns Gone on retry', async t => {
  const s = await harness(t), mail = s.issue({ items: [{ id: 2002, count: 2 }], copper: 20, gold: 3 });
  const r = await s.request(2402, w => w.i32(mail.id));
  assert.equal(r.op, 1); assert.equal(r.code, 0); assert.equal(r.row & 7, 7);
  assert.equal(s.count(2002), 2); assert.equal(s.role.copper, 120); assert.equal(s.role.wallet.gold, 53);
  assert.equal(mail.got, 7); assert.equal(mail.gotLines, 1); assert.ok(Number.isSafeInteger(mail.claimed) && mail.claimed > 0);
  const after = structuredClone(s.role), duplicate = await s.request(2402, w => w.i32(mail.id));
  assert.equal(duplicate.code, 1); assert.deepEqual(s.role, after);
});

test('mail wire: 2403 ClaimAll grants every pending gift in one batch and skips empty mail', async t => {
  const s = await harness(t), first = s.issue({ copper: 20 }), second = s.issue({ gold: 3 }), empty = s.issue({});
  const r = await s.request(2403);
  assert.equal(r.op, 2); assert.equal(r.code, 0); assert.equal(r.done, 2); assert.equal(r.row, 0); assert.equal(r.left, 3);
  assert.equal(s.role.copper, 120); assert.equal(s.role.wallet.gold, 53); assert.ok(first.claimed); assert.ok(second.claimed); assert.equal(!!empty.claimed, false);
});

test('mail wire: 2404 delete requires confirmation for pending gifts and reports the remaining box size', async t => {
  const s = await harness(t), mail = s.issue({ copper: 20 });
  const denied = await s.request(2404, w => w.i32(mail.id).u8(0));
  assert.equal(denied.op, 3); assert.equal(denied.code, 5); assert.equal(s.role.mailbox.length, 1);
  const accepted = await s.request(2404, w => w.i32(mail.id).u8(1));
  assert.equal(accepted.code, 0); assert.equal(accepted.left, 0); assert.equal(s.role.mailbox.length, 0); assert.equal(s.role.copper, 100);
});

test('mail wire: 2405 DeleteRead removes read empty and claimed mail while preserving unread mail', async t => {
  const s = await harness(t), empty = s.issue({}), claimed = s.issue({ copper: 1 }), unread = s.issue({});
  await s.request(2401, w => w.i32(empty.id)); await s.request(2402, w => w.i32(claimed.id));
  const r = await s.request(2405);
  assert.equal(r.op, 4); assert.equal(r.code, 0); assert.equal(r.done, 2); assert.equal(r.row, 0); assert.equal(r.left, 1);
  assert.deepEqual(s.role.mailbox.map(m => m.id), [unread.id]);
});

test('mail wire: broadcast -> list -> read -> ClaimItem -> duplicate -> final line -> duplicate Claim', async t => {
  const s = await harness(t);
  assert.equal(s.game.mail.broadcastSystemMail({ title: 'Quà chung', content: 'Thưởng', items: [{ id: 2002, count: 1 }, { id: 2003, count: 1 }] }), 1);
  const mail = s.role.mailbox[0];
  const p = page(packetOf(await s.exchange(2400, w => w.u16(1).u8(10)), 2421).body); assert.equal(p.rows[0].id, mail.id);
  const d = detail(packetOf(await s.exchange(2401, w => w.i32(mail.id)), 2422).body); assert.equal(d.items.length, 2);
  const first = await s.request(2406, w => w.i32(mail.id).u8(0));
  assert.equal(first.op, 6); assert.equal(first.code, 0); assert.equal(mail.gotLines, 1); assert.equal(mail.got & 1, 0); assert.equal(s.count(2002), 1); assert.equal(s.count(2003), 0);
  assert.equal(d.items[0].bind, s.role.inventory.slots.find(item => item.id === 2002).bind !== false, 'preview bind matches the granted inventory item');
  const duplicate = await s.request(2406, w => w.i32(mail.id).u8(0)); assert.equal(duplicate.code, 1); assert.equal(s.count(2002), 1);
  const last = await s.request(2406, w => w.i32(mail.id).u8(1)); assert.equal(last.code, 0); assert.equal(mail.gotLines, 3); assert.equal(mail.got & 1, 1); assert.equal(s.count(2003), 1);
  assert.equal((await s.request(2402, w => w.i32(mail.id))).code, 1);
});

test('mail wire: 2407 ReadAll marks every unread mail and returns batch counts', async t => {
  const s = await harness(t); s.issue({}); s.issue({ copper: 1 });
  const r = await s.request(2407);
  assert.equal(r.op, 7); assert.equal(r.code, 0); assert.equal(r.done, 2); assert.equal(r.unread, 0); assert.equal(r.row, 0);
  for (const mail of s.role.mailbox) { assert.ok(mail.read); assert.equal(mail.flags & 1, 1); }
});

test('mail wire: 2408 ClaimMany grants only selected gifts atomically', async t => {
  const s = await harness(t), selected = [s.issue({ copper: 2 }), s.issue({ items: [{ id: 2002, count: 1 }] })], unselected = s.issue({ gold: 3 });
  const r = await s.request(2408, w => ids(w, selected.map(mail => mail.id)));
  assert.equal(r.op, 8); assert.equal(r.code, 0); assert.equal(r.done, 2); assert.equal(r.row, 0); assert.equal(r.left, 3);
  assert.equal(s.role.copper, 102); assert.equal(s.count(2002), 1); assert.equal(s.role.wallet.gold, 50); assert.equal(!!unselected.claimed, false);
});

test('mail wire: 2409 DeleteMany validates confirm before deleting any selected mail', async t => {
  const s = await harness(t), empty = s.issue({}), gift = s.issue({ copper: 10 }), keep = s.issue({});
  const before = structuredClone(s.role);
  const denied = await s.request(2409, w => ids(w.u8(0), [empty.id, gift.id]));
  assert.equal(denied.op, 9); assert.equal(denied.code, 5); assert.equal(denied.done, 0); assert.deepEqual(s.role, before);
  const accepted = await s.request(2409, w => ids(w.u8(1), [empty.id, gift.id]));
  assert.equal(accepted.code, 0); assert.equal(accepted.done, 2); assert.equal(accepted.row, 0); assert.equal(accepted.left, 1);
  assert.deepEqual(s.role.mailbox.map(mail => mail.id), [keep.id]); assert.equal(s.role.copper, 100);
});

test('mail wire: Detail tail gotLines=5 is exactly eight bytes after the mandatory payload and parses in the client', async t => {
  const s = await harness(t), mail = s.issue({ items: [2002, 2003, 2011].map(id => ({ id, count: 1 })) });
  mail.gotLines = 5;
  const bytes = packetOf(await s.exchange(2401, w => w.i32(mail.id)), 2422).body, d = detail(bytes);
  const stringBytes = [mail.sender, mail.title, mail.content].reduce((sum, str) => sum + 2 + Buffer.byteLength(str), 0);
  assert.equal(d.tailOffset, 39 + stringBytes + 9 * 3);
  assert.equal(bytes.subarray(d.tailOffset).toString('hex'), '0000000000000005');
  assert.equal(d.zhenqi, 0); assert.equal(d.instanceCount, 0); assert.equal(d.hoursCount, 0); assert.equal(d.gotLines, 5);
  assert.equal(clientParse('detail', bytes).gotLines, 5);
});

for (const packetId of [2403, 2408]) {
  test(`mail wire: ${packetId} rolls back the whole batch when a later attachment exceeds bag capacity`, async t => {
    const s = await harness(t, { slots: bag(28) });
    const first = s.issue({ items: [{ id: 2002, count: 1 }, { id: 2003, count: 1 }], copper: 2 }), last = s.issue({ items: [{ id: 2011, count: 1 }], gold: 3 });
    const before = structuredClone(s.role); s.saves.length = 0;
    const r = await s.request(packetId, packetId === 2408 ? w => ids(w, [first.id, last.id]) : undefined);
    assert.equal(r.code, 3); assert.equal(r.done, 0); assert.deepEqual(s.role, before); assert.equal(s.saves.length, 0);
    assert.equal(s.count(2002), 0); assert.equal(s.count(2003), 0); assert.equal(s.count(2011), 0);
  });
  test(`mail wire: ${packetId} checks the aggregate currency total and rolls back all mail markers on overflow`, async t => {
    const s = await harness(t, { copper: Number.MAX_SAFE_INTEGER - 5 });
    const first = s.issue({ copper: 3 }), last = s.issue({ copper: 3 });
    const before = structuredClone(s.role); s.saves.length = 0;
    const r = await s.request(packetId, packetId === 2408 ? w => ids(w, [first.id, last.id]) : undefined);
    assert.equal(r.code, 4); assert.equal(r.done, 0); assert.deepEqual(s.role, before); assert.equal(s.saves.length, 0);
  });
}

test('mail wire: selected batches over 100 are rejected without processing anything', async t => {
  const s = await harness(t), mail = s.issue({ copper: 1 }), before = structuredClone(s.role);
  for (const id of [2408, 2409]) {
    const r = await s.request(id, w => ids(id === 2409 ? w.u8(1) : w, Array(101).fill(mail.id)));
    assert.equal(r.op, id === 2408 ? 8 : 9); assert.ok([6, 7].includes(r.code)); assert.equal(r.done, 0); assert.deepEqual(s.role, before);
  }
});

test('mail wire: two concurrent claim requests deliver exactly one reward and one Gone result', async t => {
  const s = await harness(t), mail = s.issue({ items: [{ id: 2002, count: 1 }], copper: 2, gold: 3 }), begin = s.history.length;
  const body = new Writer().i32(mail.id).bytes();
  s.socket.send(Buffer.concat([frame(2402, body), frame(2402, body)]));
  await s.waitFor(() => s.history.slice(begin).filter(p => p.id === 2424).length === 2);
  const results = s.history.slice(begin).filter(p => p.id === 2424).map(p => result(p.body));
  assert.deepEqual(results.map(r => r.code), [0, 1]); assert.equal(s.count(2002), 1); assert.equal(s.role.copper, 102); assert.equal(s.role.wallet.gold, 53);
});

test('mail wire: dead actors can List/Read, while every 2402-2409 mutation is rejected and logged once', async t => {
  const s = await harness(t), mail = s.issue({ items: [{ id: 2002, count: 1 }] });
  s.role.combat.hp = 0;
  assert.equal(page(packetOf(await s.exchange(2400, w => w.u16(1).u8(10)), 2421).body).total, 1);
  const read = await s.exchange(2401, w => w.i32(mail.id)); assert.equal(detail(packetOf(read, 2422).body).id, mail.id); assert.equal(result(packetOf(read, 2424).body).code, 0);
  const before = structuredClone(s.role), payloads = {
    2402: w => w.i32(mail.id), 2403: undefined, 2404: w => w.i32(mail.id).u8(1), 2405: undefined,
    2406: w => w.i32(mail.id).u8(0), 2407: undefined, 2408: w => ids(w, [mail.id]), 2409: w => ids(w.u8(1), [mail.id]),
  };
  for (const id of [2402, 2403, 2404, 2405, 2406, 2407, 2408, 2409]) {
    const packets = await s.exchange(id, payloads[id], 112);
    assert.equal(packets.some(p => [2422, 2424].includes(p.id)), false);
  }
  assert.deepEqual(s.role, before);
  assert.deepEqual(s.warnings, [2402, 2403, 2404, 2405, 2406, 2407, 2408, 2409].map(id => `[death-state] rejected packet=${id} role=${s.role.id}`));
});

test('mail wire: DeleteRead refuses the entire set if a read mail still has a gift', async t => {
  const s = await harness(t), empty = s.issue({}), gift = s.issue({ copper: 1 });
  await s.request(2401, w => w.i32(empty.id)); await s.request(2401, w => w.i32(gift.id));
  const before = structuredClone(s.role); s.saves.length = 0;
  const r = await s.request(2405);
  assert.equal(r.op, 4); assert.equal(r.code, 5); assert.equal(r.done, 0); assert.deepEqual(s.role, before); assert.equal(s.saves.length, 0);
});

test('mail wire: selected batch deduplicates IDs and cannot grant a reward twice', async t => {
  const s = await harness(t), mail = s.issue({ copper: 2 });
  const r = await s.request(2408, w => ids(w, [mail.id, mail.id]));
  assert.equal(r.code, 0); assert.equal(r.done, 1); assert.equal(s.role.copper, 102);
  const deletion = await s.request(2409, w => ids(w.u8(0), [mail.id, mail.id]));
  assert.equal(deletion.code, 0); assert.equal(deletion.done, 1); assert.equal(s.role.mailbox.length, 0);
});

test('mail wire: unknown or previously claimed mail rejects the whole selected claim batch', async t => {
  const s = await harness(t), pending = s.issue({ copper: 2 }), claimed = s.issue({ gold: 1 });
  await s.request(2402, w => w.i32(claimed.id));
  const before = structuredClone(s.role); s.saves.length = 0;
  for (const invalid of [999999, claimed.id]) {
    const r = await s.request(2408, w => ids(w, [pending.id, invalid]));
    assert.equal(r.code, 1); assert.equal(r.done, 0); assert.deepEqual(s.role, before); assert.equal(s.saves.length, 0);
  }
});

test('mail wire: empty gifts, invalid line indices and empty batches return explicit codes', async t => {
  const s = await harness(t), empty = s.issue({}), gift = s.issue({ items: [{ id: 2002, count: 1 }] });
  assert.equal((await s.request(2402, w => w.i32(empty.id))).code, 2);
  assert.equal((await s.request(2406, w => w.i32(gift.id).u8(5))).code, 2);
  for (const id of [2408, 2409]) {
    const r = await s.request(id, w => ids(id === 2409 ? w.u8(0) : w, []));
    assert.equal(r.code, 7); assert.equal(r.done, 0);
  }
});

test('mail wire: malformed payload lengths and invalid confirmation bytes reject before mutation', async t => {
  const s = await harness(t); s.issue({ copper: 1 });
  const before = structuredClone(s.role); s.saves.length = 0;
  const malformed = [
    [2400, Buffer.alloc(2)], [2401, Buffer.alloc(3)], [2402, Buffer.alloc(5)], [2403, Buffer.alloc(1)],
    [2404, new Writer().i32(1).u8(2).bytes()], [2405, Buffer.alloc(1)], [2406, Buffer.alloc(4)], [2407, Buffer.alloc(1)],
    [2408, new Writer().u8(2).i32(1).bytes()], [2409, new Writer().u8(0).u8(2).i32(1).bytes()],
    [2409, new Writer().u8(2).u8(1).i32(1).bytes()],
  ];
  for (const [id, body] of malformed) {
    const r = result(packetOf(await s.exchange(id, w => w.raw(body), 2424), 2424).body);
    assert.equal(r.code, 7); assert.equal(r.done, 0); assert.deepEqual(s.role, before);
  }
  assert.equal(s.saves.length, 0);
});

test('mail wire: every save in a successful multi-mail claim sees the complete batch', async t => {
  const s = await harness(t), first = s.issue({ items: [{ id: 2002, count: 1 }], copper: 2 }), last = s.issue({ gold: 3 });
  s.saves.length = 0;
  const r = await s.request(2408, w => ids(w, [first.id, last.id]));
  assert.equal(r.code, 0); assert.ok(s.saves.length > 0);
  for (const saved of s.saves) {
    assert.deepEqual(saved, s.role);
    assert.equal(saved.mailbox.every(m => Number.isSafeInteger(m.claimed) && m.claimed > 0), true);
  }
});

for (const offset of [1, 2]) {
  test(`mail wire: multi-mail claim restores inventory, currencies and all mail markers if save ${offset} throws`, async t => {
    const s = await harness(t), first = s.issue({ items: [{ id: 2002, count: 1 }], copper: 2 }), last = s.issue({ gold: 3 });
    const before = structuredClone(s.role), inventory = s.role.inventory, wallet = s.role.wallet;
    const original = new Error('simulated batch save failure ' + offset);
    s.failSave(original, offset);
    await assert.rejects(s.request(2408, w => ids(w, [first.id, last.id])), error => error === original);
    assert.deepEqual(s.role, before); assert.equal(s.role.inventory, inventory); assert.equal(s.role.wallet, wallet);
    assert.equal(s.count(2002), 0); assert.equal(!!first.claimed, false); assert.equal(!!last.claimed, false);
  });
}

test('mail wire: attachment bit 15 survives the full u16 range and issuance rejects a seventeenth line', async t => {
  const s = await harness(t), items = Array.from({ length: 16 }, () => ({ id: 30101, count: 1 }));
  const before = structuredClone(s.role); s.saves.length = 0;
  assert.throws(() => s.issue({ items: [...items, { id: 30101, count: 1 }] }), /16/);
  assert.deepEqual(s.role, before); assert.equal(s.saves.length, 0);
  const mail = s.issue({ items });
  assert.equal((await s.request(2406, w => w.i32(mail.id).u8(15))).code, 0);
  assert.equal(mail.gotLines, 0x8000); assert.equal(s.count(30101), 1);
  const partial = packetOf(await s.exchange(2401, w => w.i32(mail.id)), 2422).body;
  assert.equal(detail(partial).gotLines, 0x8000); assert.equal(clientParse('detail', partial).gotLines, 0x8000);
  assert.equal((await s.request(2402, w => w.i32(mail.id))).code, 0);
  assert.equal(mail.gotLines, 0xffff); assert.equal(s.count(30101), 16);
  const full = packetOf(await s.exchange(2401, w => w.i32(mail.id)), 2422).body;
  assert.equal(detail(full).gotLines, 0xffff); assert.equal(clientParse('detail', full).gotLines, 0xffff);
});

test('mail wire: legacy mail with more than 16 lines is refused without changing read or claim state', async t => {
  const s = await harness(t), mail = s.issue({ items: [{ id: 30101, count: 1 }] });
  mail.items = Array.from({ length: 17 }, () => ({ id: 30101, count: 1 }));
  const before = structuredClone(s.role); s.saves.length = 0;
  for (const id of [2401, 2402]) {
    const r = await s.request(id, w => w.i32(mail.id));
    assert.equal(r.code, 6); assert.equal(r.done, 0); assert.deepEqual(s.role, before);
  }
  assert.equal(s.saves.length, 0);
});

test('mail wire: rows=255 with maximum Unicode titles stays within the u16 frame limit', async t => {
  const s = await harness(t), title = 'ễ'.repeat(100), sender = '界'.repeat(50);
  for (let index = 0; index < 101; index++) s.issue({ title, sender });
  const packets = await s.exchange(2400, w => w.u16(1).u8(255));
  const response = packetOf(packets, 2421), p = page(response.body);
  assert.equal(p.total, 101); assert.equal(p.pages, 2); assert.equal(p.rows.length, 100);
  assert.ok(response.raw.length < 65536); assert.equal(response.raw.readUInt16BE(0), response.raw.length);
  assert.ok(p.rows.every(row => row.title === title && row.from === sender));
  assert.deepEqual(clientParse('page', response.body), p);
  const second = page(packetOf(await s.exchange(2400, w => w.u16(2).u8(255)), 2421).body);
  assert.equal(second.rows.length, 1);
});
