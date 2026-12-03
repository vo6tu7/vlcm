const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const acorn = require('acorn');
const { Writer } = require('../src/network/codec.cjs');

const client = path.resolve(__dirname, '../../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src');
const source = fs.readFileSync(path.join(client, 'chunk-XH24KRKJ.js'), 'utf8');
const main = fs.readFileSync(path.join(client, 'main.js'), 'utf8');
const tradeId = '0c6569ca-8413-4e27-b219-1b7729ed762a';
const token = 'test-lock-token';
function meta(writer, state = 2, revision = 1) {
  return writer.u8(1).str(tradeId).u32(revision).str(token).u8(state);
}
class Reader {
  constructor(body) { this.body = body; this.offset = 0; this.bad = false; }
  number(method, bytes) {
    if (this.offset + bytes > this.body.length) { this.bad = true; return 0; }
    const n = this.body[method](this.offset); this.offset += bytes; return n;
  }
  u8() { return this.number('readUInt8', 1); }
  u16() { return this.number('readUInt16BE', 2); }
  i32() { return this.number('readInt32BE', 4); }
  f64() { return this.number('readDoubleBE', 8); }
  str() {
    const length = this.u16();
    if (this.offset + length > this.body.length) { this.bad = true; return ''; }
    const value = this.body.toString('utf8', this.offset, this.offset + length); this.offset += length; return value;
  }
}
function book() {
  const start = source.indexOf('var D=class'), end = source.indexOf('function Z(', start);
  assert.ok(start >= 0 && end > start);
  return vm.runInNewContext(source.slice(start, end) + '; new D()', {
    _: () => ({ items: [], copper: 0, gold: 0, locked: false, mount: null }),
    o: () => { throw new Error('Item parsing delegated to the original ItemStore'); },
    l: reader => { assert.equal(reader.u16(), 0); },
  });
}
function open(book, state = 2, revision = 1) {
  return book.readOpen(new Reader(meta(new Writer().i32(2).str('Peer').u16(30), state, revision).bytes()));
}

test('trade browser modules parse, and every C870 action echoes v1 metadata', () => {
  acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'module' });
  acorn.parse(main, { ecmaVersion: 'latest', sourceType: 'module' });
  const model = book(); open(model, 3, 0x80000001);
  const at = main.indexOf('al5=(alr,als)=>', main.indexOf('var Snt='));
  const sender = main.slice(at + 4, main.indexOf(',al6=', at));
  const packets = [];
  const send = vm.runInNewContext('(' + sender + ')', {
    al1: { socket: { send: (id, fn) => { const w = new Writer(); fn(w); packets.push({ id, body: w.bytes() }); } } },
    al2: model,
    b: value => ({ 0x140f: 'socket', 0x796: 'send' })[value],
  });
  for (let action = 1; action <= 10; action++) {
    send(action, writer => writer.u8(99));
    const packet = packets.at(-1), reader = new Reader(packet.body);
    assert.equal(packet.id, 870);
    assert.equal(reader.u8(), action);
    assert.equal(reader.u8(), 99, 'existing action payload is preserved');
    assert.equal(reader.u8(), 1);
    assert.equal(reader.str(), action === 1 ? '' : tradeId);
    assert.equal(reader.i32() >>> 0, action === 1 ? 0 : 0x80000001);
    assert.equal(reader.str(), action === 1 ? '' : token);
    assert.equal(reader.offset, packet.body.length);
  }
});

test('trade book parses legacy response fields before metadata and rejects truncated metadata', () => {
  const model = book();
  assert.equal(open(model), true);
  assert.equal(model.tradeId, tradeId);
  assert.equal(model.lockToken, token);
  assert.equal(model.readMoney(new Reader(meta(new Writer().i32(2).f64(100).i32(0)).bytes()), 1), true);
  assert.equal(model.other.copper, 100);
  assert.equal(model.readItems(new Reader(meta(new Writer().i32(2).u8(0).u16(0)).bytes()), 1), true);
  assert.equal(model.other.items.length, 0);
  assert.equal(model.readMount(new Reader(meta(new Writer().i32(2).i32(-1).i32(0)).bytes()), 1), true);
  assert.equal(model.other.mount, null);
  const bad = meta(new Writer().i32(2).f64(999).i32(0)).bytes().subarray(0, -1);
  assert.equal(model.readMoney(new Reader(bad), 1), false);
  assert.equal(model.other.copper, 100, 'truncated replies cannot partially update the book');
});

test('the unconfirmed client can confirm in accepted state, while committing disables it', () => {
  const model = book(); open(model, 3);
  model.readLock(new Reader(meta(new Writer().i32(1).u8(1), 3).bytes()), 1);
  model.readLock(new Reader(meta(new Writer().i32(2).u8(1), 3).bytes()), 1);
  assert.equal(model.canConfirm(), true);
  model.readLock(new Reader(meta(new Writer().i32(2).u8(1), 4).bytes()), 1);
  assert.equal(model.canConfirm(), true);
  model.confirmSent = true;
  assert.equal(model.canConfirm(), false);
  model.confirmSent = false;
  model.readLock(new Reader(meta(new Writer().i32(2).u8(1), 5).bytes()), 1);
  assert.equal(model.canConfirm(), false);
});

test('rollback keeps the trade UI open, clears confirmation, and refreshes the lock token', () => {
  const model = book(); open(model, 5);
  model.confirmSent = true; model.self.locked = true; model.other.locked = true;
  const w = new Writer().u8(0).str('Túi đồ đã đầy.');
  w.u8(1).str(tradeId).u32(2).str('retry-lock-token').u8(2);
  const result = model.readResult(new Reader(w.bytes()));
  assert.equal(result.keepOpen, true);
  assert.equal(model.open, true);
  assert.equal(model.confirmSent, false);
  assert.equal(model.self.locked, false);
  assert.equal(model.other.locked, false);
  assert.equal(model.lockToken, 'retry-lock-token');
  assert.ok(main.includes('if(als.keepOpen){alc.render();return;}'));
});

test('completed/cancelled results close the book, and both invitation recipients store metadata', () => {
  const model = book(); open(model);
  const result = model.readResult(new Reader(meta(new Writer().u8(1).f64(100).i32(0).str('').u8(0), 6).bytes()));
  assert.equal(result.ok, true);
  assert.equal(model.open, false);
  assert.equal(model.state, 6);
  open(model);
  assert.equal(model.readResult(new Reader(meta(new Writer().u8(0).str('Hủy giao dịch.'), 7).bytes())).ok, false);
  assert.equal(model.open, false);
  const callback = 'alr=>{let invite=al2.readInvite(alr);invite&&invite.id!==al3()&&alh(invite.id,invite.name);}';
  assert.ok(main.includes(callback));
  for (const selfId of [1, 2]) {
    const invited = [], invitationBook = book();
    const invite = vm.runInNewContext('(' + callback + ')', {
      al2: invitationBook, al3: () => selfId, alh: (...args) => invited.push(args),
    });
    invite(new Reader(meta(new Writer().i32(1).str('Inviter'), 1, 0).bytes()));
    assert.equal(invitationBook.tradeId, tradeId);
    assert.equal(invited.length, selfId === 1 ? 0 : 1);
  }
});
