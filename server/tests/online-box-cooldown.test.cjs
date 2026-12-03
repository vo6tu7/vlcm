const test = require('node:test');
const assert = require('node:assert/strict');
const { Writer } = require('../src/network/codec.cjs');
const inventoryFactory = require('../src/gameplay/inventory.cjs');
const welfareFactory = require('../src/gameplay/welfare.cjs');

const START = Date.parse('2026-11-28T10:00:00+07:00');
const COOLDOWN = 5 * 60 * 1000;

function setup(role = {
  id: 100005,
  inventory: { pages: 1, slots: [], originalCatalogVersion: 1 },
}) {
  const packets = [], notices = [], saved = [];
  let time = START;
  const ws = { role };
  const send = (peer, id, fn) => {
    const w = new Writer();
    fn(w);
    packets.push({ id, buf: w.bytes() });
  };
  const inventory = inventoryFactory({ send, save: () => {} });
  const welfare = welfareFactory({
    send,
    save: () => saved.push(JSON.parse(JSON.stringify(role))),
    inventory,
    notice: (peer, text) => notices.push(text),
    now: () => time,
  });
  return {
    ws, role, packets, notices, saved, inventory, welfare,
    at: value => { time = value; },
    claim: () => welfare.handle(ws, 535, Buffer.alloc(0)),
    query: () => welfare.handle(ws, 533, Buffer.alloc(0)),
    count: id => role.inventory.slots.filter(it => it.id === id).reduce((sum, it) => sum + it.count, 0),
    box: () => {
      const p = packets.filter(p => p.id === 552).at(-1);
      assert.ok(p, 'D.Box must be sent');
      assert.equal(p.buf.length, 5, 'D.Box is u8(has), i32(cd in seconds)');
      return { has: p.buf[0], cd: p.buf.readInt32BE(1) };
    },
  };
}

test('online query reports a ready box without awarding or starting a cooldown', () => {
  const s = setup();
  assert.equal(s.query(), true);
  assert.ok(s.packets.some(p => p.id === 551), 'existing online info remains present');
  assert.deepEqual(s.box(), { has: 1, cd: 0 });
  assert.equal(s.count(30101), 0);
  assert.equal(s.count(30201), 0);
  assert.equal(s.role.onlineBoxNextAt, undefined);
  assert.equal(s.saved.length, 0);
});

test('online box grants once per five minutes and reports remaining whole seconds', () => {
  const s = setup();
  assert.equal(s.claim(), true);
  assert.equal(s.count(30101), 5);
  assert.equal(s.count(30201), 5);
  assert.equal(s.role.onlineBoxNextAt, START + COOLDOWN);
  assert.deepEqual(s.box(), { has: 1, cd: 300 });
  assert.equal(s.saved.length, 1);
  assert.equal(s.saved[0].onlineBoxNextAt, START + COOLDOWN, 'deadline is included in persisted role');

  for (let i = 0; i < 10; i++) s.claim();
  assert.equal(s.count(30101), 5, 'repeated packet 535 must not duplicate rewards');
  assert.equal(s.count(30201), 5);
  assert.equal(s.saved.length, 1);

  s.at(START + 1001);
  s.query();
  assert.deepEqual(s.box(), { has: 1, cd: 299 }, 'client countdown is seconds, rounded up');
  s.at(START + COOLDOWN - 1);
  s.claim();
  assert.deepEqual(s.box(), { has: 1, cd: 1 });
  assert.equal(s.count(30101), 5);
  s.at(START + COOLDOWN);
  s.claim();
  assert.equal(s.count(30101), 10);
  assert.equal(s.count(30201), 10);
  assert.equal(s.saved.length, 2);
  assert.equal(s.role.onlineBoxNextAt, START + 2 * COOLDOWN);
  assert.deepEqual(s.box(), { has: 1, cd: 300 });
});

test('serialized role keeps the cooldown across new sockets and welfare instances', () => {
  const first = setup();
  first.claim();
  const next = setup(JSON.parse(JSON.stringify(first.saved[0])));
  next.at(START + 60 * 1000);
  next.query();
  assert.deepEqual(next.box(), { has: 1, cd: 240 });
  next.claim();
  assert.equal(next.count(30101), 5);
  assert.equal(next.saved.length, 0);
  next.at(START + COOLDOWN);
  next.claim();
  assert.equal(next.count(30101), 10);
  assert.equal(next.count(30201), 10);
  assert.equal(next.saved.length, 1);
});

for (const filled of [29, 30]) {
  test(`online box grant is atomic with ${filled} of 30 bag slots occupied`, () => {
    const s = setup({
      id: 100005,
      inventory: {
        pages: 1,
        slots: Array.from({ length: filled }, (_, i) => ({ slot: 100 + i, id: 900001, count: 99 })),
        originalCatalogVersion: 1,
      },
    });
    const before = structuredClone(s.role.inventory);
    s.claim();
    assert.deepEqual(s.role.inventory, before, 'failure of either reward must leave the bag unchanged');
    assert.equal(s.role.onlineBoxNextAt, undefined, 'failed grant must remain eligible');
    assert.equal(s.saved.length, 0);
    assert.deepEqual(s.box(), { has: 1, cd: 0 });
    assert.ok(s.notices.some(n => n.includes('đầy')), 'bag failure must be reported');
    assert.ok(!s.notices.some(n => n.includes('thành công')), 'failure must not report success');

    s.role.inventory.slots = s.role.inventory.slots.slice(0, 28);
    s.claim();
    assert.equal(s.count(30101), 5);
    assert.equal(s.count(30201), 5);
    assert.equal(s.role.onlineBoxNextAt, START + COOLDOWN);
    assert.equal(s.saved.length, 1);
  });
}
