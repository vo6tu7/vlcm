const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { World } = require("../src/world/world.cjs");
const { Writer } = require("../src/network/codec.cjs");

function setup(zhenqi = 2000, copper = 5000) {
  const packets = [];
  const world = new World({ enter: () => {}, leave: () => {} });
  const ws = {
    ready: true,
    role: {
      id: 100001, party: 1, head: 10, level: 20, scene: 20001, x: 90, y: 94,
      copper, zhenqi: { now: zhenqi, max: 1000000 },
      known: { 51011: { level: 12, slot: 4 } },
    },
  };
  const game = require("../src/gameplay/gameplay.cjs")({
    send: (peer, id, fn) => {
      const w = new Writer();
      fn(w);
      packets.push({ id, b: w.bytes() });
    },
    save: () => {},
    world,
    clients: new Set([ws]),
  });
  game.init(ws.role);
  return { game, ws, packets };
}
function upgrade(s) {
  const b = Buffer.alloc(5);
  b.writeInt32BE(51011);
  s.game.handle(s.ws, 1201, b);
}
function last(s, id) {
  return s.packets.filter((p) => p.id === id).at(-1);
}
function upEntry(body, skill) {
  const count = body.readUInt8(8);
  let off = 9;
  for (let i = 0; i < count; i++) {
    const id = body.readInt32BE(off);
    if (id === skill)
      return {
        level: body.readUInt16BE(off + 4),
        need: body.readUInt16BE(off + 6),
        copper: body.readDoubleBE(off + 8),
        total: body.readInt32BE(off + 16),
        train: body.readInt32BE(off + 20),
      };
    off += 25;
  }
  return null;
}

test("skill upgrade requires and consumes Chân khí, matches packet 1212", () => {
  const s = setup(40);
  upgrade(s);
  assert.equal(s.ws.role.known[51011].level, 12, "blocked without enough qi");
  assert.equal(s.ws.role.copper, 5000);
  assert.equal(s.ws.role.zhenqi.now, 40);
  const refused = last(s, 112);
  assert.ok(refused, "client receives a refuse notice");
  assert.match(refused.b.toString("utf8"), /chân khí/i);

  s.ws.role.zhenqi.now = 100;
  upgrade(s);
  assert.equal(s.ws.role.known[51011].level, 13, "upgraded when affordable");
  assert.equal(s.ws.role.copper, 3800);
  assert.equal(s.ws.role.zhenqi.now, 56, "qi deducted alongside copper");
  const qi = last(s, 751);
  assert.equal(qi.b.readInt32BE(0), 56, "client qi register refreshed");
  const up = upEntry(last(s, 1212).b, 51011);
  assert.deepEqual(up, { level: 13, need: 14, copper: 1300, total: 46, train: 0 });
});
