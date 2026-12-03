const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Grid } = require('../src/map/collision.cjs');
const { Writer } = require('../src/network/codec.cjs');
const { Ground } = require('../src/movement/ground.cjs');

function setup({ speed = 150, walls = [] } = {}) {
  const bytes = Buffer.alloc(10 + 160 * 20);
  bytes.write('VMAP'); bytes[4] = 1;
  bytes.writeUInt16BE(160, 6); bytes.writeUInt16BE(20, 8);
  for (const [x, y] of walls) bytes[10 + y * 160 + x] = 1;
  const grid = new Grid(bytes), ws = { ready: true, role: { scene: 1, x: 5, y: 5 } };
  let clock = 0, permitted = true, currentSpeed = speed;
  const moved = [];
  const ground = new Ground({
    collision: { maps: new Map([[1, grid]]) },
    speed: () => currentSpeed, now: () => clock, allowed: () => permitted,
    move: (_, x, y) => moved.push([x, y]),
  });
  return { ground, ws, moved, grid, at: ms => { clock = ms; return ground.tick(ws); },
    allow: value => { permitted = value; }, speed: value => { currentSpeed = value; } };
}
function walk(x, y, directions) {
  const packed = Buffer.alloc(Math.ceil(directions.length / 2));
  directions.forEach((d, i) => { packed[i >> 1] |= d << (i % 2 ? 0 : 4); });
  return new Writer().i16(x).i16(y).u8(directions.length).raw(packed).u8(0).bytes();
}
const stop = (x, y) => new Writer().i16(x).i16(y).u8(0).bytes();

test('walk future path does not instantly teleport; authority follows 25px tiles at 150px/s', () => {
  const { ground, ws, at } = setup();
  assert.equal(ground.walk(ws, walk(5, 5, [3, 3, 3])).ok, true);
  assert.deepEqual([ws.role.x, ws.role.y], [5, 5]);
  at(166); assert.equal(ws.role.x, 5);
  at(167); assert.equal(ws.role.x, 6);
  at(499); assert.equal(ws.role.x, 7);
  at(501); assert.equal(ws.role.x, 8);
});

test('reject forged stop/origin, out of bounds and diagonal corner cutting', () => {
  const { ground, ws } = setup({ walls: [[6, 5]] });
  assert.equal(ground.stop(ws, stop(140, 5)).ok, false);
  assert.equal(ground.walk(ws, walk(140, 5, [3])).ok, false);
  assert.equal(ground.walk(ws, walk(5, 5, [3])).ok, false);
  assert.equal(ground.walk(ws, walk(5, 5, [4])).ok, false);
  assert.equal(ground.walk(ws, walk(5, 5, [0, 0, 0, 0, 0, 0])).ok, false);
  assert.deepEqual([ws.role.x, ws.role.y], [5, 5]);
});

test('every intermediate tile is checked, even when the final cell is walkable', () => {
  const { ground, ws } = setup({ walls: [[7, 5]] });
  assert.equal(ground.walk(ws, walk(5, 5, [3, 3, 3])).ok, false);
  assert.equal(ground.stop(ws, stop(8, 5)).ok, false);
});

test('Stop may finish the current next waypoint and truncate the remaining route', () => {
  const { ground, ws, at } = setup();
  ground.walk(ws, walk(5, 5, [3, 3, 3])); at(70);
  assert.equal(ground.stop(ws, stop(6, 5)).ok, true);
  assert.equal(ws.role.x, 5);
  at(167); assert.equal(ws.role.x, 6);
  at(1000); assert.equal(ws.role.x, 6);
});

test('midsegment reroute starts at the next waypoint without crediting its remaining time', () => {
  const { ground, ws, at } = setup();
  ground.walk(ws, walk(5, 5, [3, 3, 3])); at(70);
  assert.equal(ground.walk(ws, walk(6, 5, [5, 5])).ok, true);
  at(160); assert.deepEqual([ws.role.x, ws.role.y], [5, 5]);
  at(167); assert.deepEqual([ws.role.x, ws.role.y], [6, 5]);
  at(335); assert.deepEqual([ws.role.x, ws.role.y], [6, 6]);
  at(501); assert.deepEqual([ws.role.x, ws.role.y], [6, 7]);
});

test('normal 120 step chunks and 10 step lookahead queue without crediting future positions', () => {
  const { ground, ws, at } = setup();
  assert.equal(ground.walk(ws, walk(5, 5, Array(120).fill(3))).ok, true);
  at(18400); assert.equal(ws.role.x, 115);
  assert.equal(ground.walk(ws, walk(125, 5, Array(20).fill(3))).ok, true);
  assert.equal(ws.role.x, 115);
  at(20001); assert.equal(ws.role.x, 125);
  at(23335); assert.equal(ws.role.x, 145);
});

test('burst routes cannot advance faster than elapsed time and cannot grow an unbounded queue', () => {
  const { ground, ws, at } = setup();
  for (let i = 0; i < 50; i++) assert.equal(ground.walk(ws, walk(5, 5, [3, 3, 3])).ok, true);
  assert.equal(ws.role.x, 5);
  assert.equal(ground.walk(ws, walk(8, 5, [3, 3, 3])).ok, true);
  assert.equal(ground.walk(ws, walk(11, 5, [3, 3, 3])).ok, true);
  at(167); assert.equal(ws.role.x, 6);
  at(501); assert.equal(ws.role.x, 8);
  for (let i = 14; i < 150; i += 3) ground.walk(ws, walk(i, 5, [3, 3, 3]));
  assert.ok(ws.role.x <= 8);
});

test('diagonal travel uses Euclidean pixel distance', () => {
  const { ground, ws, at } = setup();
  assert.equal(ground.walk(ws, walk(5, 5, [4])).ok, true);
  at(235); assert.deepEqual([ws.role.x, ws.role.y], [5, 5]);
  at(236); assert.deepEqual([ws.role.x, ws.role.y], [6, 6]);
});

test('speed changes reschedule remaining travel rather than keeping a previous mount speed', () => {
  const { ground, ws, at, speed } = setup({ speed: 300 });
  ground.walk(ws, walk(5, 5, [3, 3, 3])); at(50); speed(150); at(50);
  at(116); assert.equal(ws.role.x, 5);
  at(117); assert.equal(ws.role.x, 6);
  at(284); assert.equal(ws.role.x, 7);
});

test('external scene/position changes and reset cancel old movement (jump, knockback, transfer)', () => {
  const { ground, ws, at } = setup();
  ground.walk(ws, walk(5, 5, [3, 3, 3])); ws.role.x = 20;
  at(500); assert.equal(ws.role.x, 20);
  ground.walk(ws, walk(20, 5, [3])); ground.reset(ws);
  at(1000); assert.equal(ws.role.x, 20);
  ground.walk(ws, walk(20, 5, [3])); ws.role.scene = 2;
  at(1500); assert.equal(ws.role.x, 20);
});

test('blocked or dead actors stop at the current authoritative tile', () => {
  const { ground, ws, at, allow } = setup();
  ground.walk(ws, walk(5, 5, [3, 3, 3])); at(170); allow(false);
  assert.equal(at(190).stopped, true);
  at(1500); assert.equal(ws.role.x, 6);
  assert.equal(ground.walk(ws, walk(6, 5, [3])).ok, false);
  allow(true); assert.equal(ground.walk(ws, walk(6, 5, [3])).ok, true);
  at(1668); assert.equal(ws.role.x, 7);
});

test('missing terrain and malformed packets fail closed without changing coordinates', () => {
  const { ground, ws } = setup();
  for (const b of [Buffer.alloc(0), Buffer.alloc(6), walk(5, 5, [9])]) {
    assert.equal(ground.walk(ws, b).ok, false);
  }
  ws.role.scene = 999;
  assert.equal(ground.walk(ws, walk(5, 5, [3])).ok, false);
  assert.deepEqual([ws.role.x, ws.role.y], [5, 5]);
});

test('new observers receive only remaining validated steps rooted at the authoritative tile', () => {
  const { ground, ws, at } = setup();
  assert.equal(ground.remaining(ws), null);
  ground.walk(ws, walk(5, 5, [3, 3, 5])); at(170);
  const snapshot = ground.remaining(ws);
  assert.equal(snapshot.speed, 150);
  assert.deepEqual(snapshot.body, walk(6, 5, [3, 5]));
  at(501); assert.equal(ground.remaining(ws), null);
});

test('observer snapshots include an already queued extension beyond the 120-step client chunk size', () => {
  const { ground, ws } = setup();
  ground.walk(ws, walk(5, 5, Array(120).fill(3)));
  ground.walk(ws, walk(125, 5, Array(20).fill(3)));
  const snapshot = ground.remaining(ws);
  assert.equal(snapshot.body[4], 140);
  assert.equal(snapshot.body.length, 76);
});

test('a late Stop retraces only the recent route and pays for the reverse step', () => {
  const { ground, ws, at } = setup();
  ground.walk(ws, walk(5, 5, [3, 3, 3])); at(340);
  assert.equal(ws.role.x, 7);
  assert.equal(ground.stop(ws, stop(6, 5)).ok, true);
  assert.equal(ws.role.x, 7);
  at(506); assert.equal(ws.role.x, 7);
  at(507); assert.equal(ws.role.x, 6);
  at(1000); assert.equal(ground.stop(ws, stop(5, 5)).ok, false);
});

test('repeated future chunk appends have a bounded total queue', () => {
  const { ground, ws } = setup();
  assert.equal(ground.walk(ws, walk(5, 5, Array(120).fill(3))).ok, true);
  assert.equal(ground.walk(ws, walk(125, 5, [5, ...Array(119).fill(7)])).ok, true);
  const result = ground.walk(ws, walk(6, 6, Array(20).fill(3)));
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'queue');
  assert.deepEqual([ws.role.x, ws.role.y], [5, 5]);
});
