const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const syncFs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { WebSocket } = require('ws');
const { Grid } = require('../src/map/collision.cjs');

const root = path.resolve(__dirname, '../..');
const scene = JSON.parse(syncFs.readFileSync(path.join(root, 'resolved-data/scene/20001.json')));
const grid = new Grid(syncFs.readFileSync(path.join(root, 'resolved-data/map', scene.pathName + '.vmap')));
const directions = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
const origin = { x: 85, y: 92 };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function frame(id, body = Buffer.alloc(0)) {
  const result = Buffer.alloc(6 + body.length);
  result.writeUInt16BE(result.length);
  result.writeInt32BE(id, 2);
  body.copy(result, 6);
  return result;
}

function walk(points) {
  const count = points.length - 1;
  const body = Buffer.alloc(6 + Math.ceil(count / 2));
  body.writeInt16BE(points[0].x);
  body.writeInt16BE(points[0].y, 2);
  body[4] = count;
  for (let i = 0; i < count; i++) {
    const direction = directions.findIndex(([dx, dy]) =>
      points[i + 1].x - points[i].x === dx && points[i + 1].y - points[i].y === dy);
    assert.notEqual(direction, -1, 'test route must contain adjacent tiles');
    body[5 + (i >> 1)] |= direction << (i % 2 ? 0 : 4);
  }
  return frame(10061, body);
}

function stop(point) {
  const body = Buffer.alloc(5);
  body.writeInt16BE(point.x);
  body.writeInt16BE(point.y, 2);
  return frame(3, body);
}

function line(start, dx, dy, count) {
  return Array.from({ length: count + 1 }, (_, i) => ({ x: start.x + dx * i, y: start.y + dy * i }));
}

function valid(points) {
  return points.slice(1).every((point, i) => grid.canStep(points[i].x, points[i].y, point.x, point.y));
}

function wallCrossing() {
  // Both endpoints are ordinary walkable tiles, but an intervening cell or
  // diagonal corner blocks the route. Bounds-only validation accepts this.
  for (let radius = 0; radius <= 30; radius++) {
    for (let y = origin.y - radius; y <= origin.y + radius; y++) {
      for (let x = origin.x - radius; x <= origin.x + radius; x++) {
        if (grid.solid(x, y)) continue;
        for (const [dx, dy] of directions) {
          for (let count = 2; count <= 10; count++) {
            const points = line({ x, y }, dx, dy, count);
            const end = points.at(-1);
            if (!grid.solid(end.x, end.y) && !valid(points)) return points;
          }
        }
      }
    }
  }
  throw Error('No wall crossing fixture found in the original scene');
}

async function waitFor(fn, label, timeout = 5000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await fn()) return;
    await delay(10);
  }
  throw Error('Timed out: ' + label);
}

async function withServer(start, run) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mct-ground-network-'));
  const state = path.join(directory, 'state.json');
  let child, socket;
  let output = '';
  const initialRole = { id: 100001, account: 'ground-test', name: 'Ground', party: 1,
    head: 10, sex: 0, body: 158, level: 1, scene: 20001, x: start.x, y: start.y };
  try {
    await fs.writeFile(state, JSON.stringify({ next: 100002, roles: [initialRole] }));
    const script = [
      'const app=require(process.argv[1]);',
      'app.server.once("listening",()=>process.send({port:app.server.address().port}));',
      'process.on("message",message=>{if(message&&message.type==="shutdown")app.shutdown();});',
      'app.server.once("close",()=>{if(process.connected)process.disconnect();});',
    ].join('');
    child = spawn(process.execPath, ['-e', script, path.join(root, 'server/src/app.cjs')], {
      cwd: root,
      env: { ...process.env, HOST: '127.0.0.1', PORT: '0', STATE_FILE: state,
        MYSQL_URL: '', REDIS_URL: '', TRAINING_DUMMY: '', SAVE_INTERVAL_MS: '60000', ADMIN_SHUTDOWN_TOKEN: '' },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    child.stdout.on('data', chunk => { output = (output + chunk).slice(-2000); });
    child.stderr.on('data', chunk => { output = (output + chunk).slice(-2000); });
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Server did not start: ' + output)), 10000);
      child.once('message', message => { clearTimeout(timer); resolve(message.port); });
      child.once('exit', code => { clearTimeout(timer); reject(Error('Server exited at startup (' + code + '): ' + output)); });
    });
    const api = async (route, body) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/${route}`, {
        method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' }, body: JSON.stringify(body),
      });
      assert.equal(response.status, 200, route);
      return response.json();
    };
    const { token } = await api('login', { account: initialRole.account });
    const messages = [];
    socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    socket.on('message', packet => messages.push(packet));
    await once(socket, 'open');
    const hello = Buffer.alloc(8 + Buffer.byteLength(token));
    hello.writeUInt16BE(3);
    hello.writeUInt16BE(Buffer.byteLength(token), 2);
    hello.write(token, 4);
    hello.writeInt32BE(initialRole.id, 4 + Buffer.byteLength(token));
    socket.send(frame(1, hello));
    await waitFor(() => messages.some(packet => packet.readInt32BE(2) === 102), 'enter scene');
    const ready = Buffer.alloc(4); ready.writeInt32BE(20001);
    socket.send(frame(2, ready));
    await waitFor(() => messages.some(packet => packet.readInt32BE(2) === 103), 'scene ready');
    let serial = 0;
    const sync = async (...packets) => {
      // A same-socket chat echo is an ordering barrier after the movement
      // frames, so an HTTP read cannot race ahead of WebSocket dispatch.
      const marker = 'ground-barrier-' + ++serial;
      const body = Buffer.alloc(3 + Buffer.byteLength(marker));
      body.writeUInt16BE(Buffer.byteLength(marker), 1); body.write(marker, 3);
      const begin = messages.length;
      socket.send(Buffer.concat([...packets, frame(4, body)]));
      await waitFor(() => messages.slice(begin).some(packet =>
        packet.readInt32BE(2) === 108 && packet.includes(marker)), 'movement dispatch');
    };
    const position = async () => {
      const response = await api('role/list', { token });
      const role = response.roles.find(role => role.id === initialRole.id);
      return { x: role.x, y: role.y };
    };
    await run({ sync, position, messages, socket });
  } finally {
    socket?.terminate();
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      if (child.connected) child.send({ type: 'shutdown' });
      const fallback = setTimeout(() => child.kill('SIGKILL'), 6000);
      try { await exited; } finally { clearTimeout(fallback); }
    }
    await fs.rm(directory, { recursive: true, force: true });
  }
}

test('ground network rejects forged Stop teleports and arbitrary Walk origins', { timeout: 20000 }, async () => {
  const straight = line(origin, 1, 0, 20);
  assert.ok(valid(straight));
  await withServer(origin, async ({ sync, position }) => {
    await sync(stop(straight.at(-1)));
    assert.deepEqual(await position(), origin, 'Stop cannot supply a new unvalidated position');
    await sync(walk(straight.slice(15, 19)));
    assert.deepEqual(await position(), origin, 'Walk must start on the authoritative current route');
  });
});

test('ground network rejects a walkable endpoint reached through blocked terrain', { timeout: 20000 }, async () => {
  const points = wallCrossing();
  assert.equal(grid.solid(points[0].x, points[0].y), false);
  assert.equal(grid.solid(points.at(-1).x, points.at(-1).y), false);
  assert.equal(valid(points), false);
  await withServer(points[0], async ({ sync, position }) => {
    await sync(walk(points));
    await delay(100);
    assert.deepEqual(await position(), points[0], 'the entire route must pass collision validation before it is accepted');
  });
});

test('ground network advances valid routes over time and burst chunks cannot accelerate movement', { timeout: 20000 }, async () => {
  const points = line(origin, 1, 0, 20);
  assert.ok(valid(points));
  await withServer(origin, async ({ sync, position }) => {
    const sent = Date.now();
    await sync(walk(points.slice(0, 9)), walk(points.slice(8, 17)), walk(points.slice(16)),
      walk(points.slice(0, 9)), walk(points.slice(8, 17)), walk(points.slice(16)));
    const early = await position();
    assert.notDeepEqual(early, points.at(-1), 'announcing a future route must not commit its endpoint immediately');
    await delay(250);
    const current = await position();
    const distance = Math.hypot(current.x - origin.x, current.y - origin.y);
    const allowed = (Date.now() - sent) * 150 / 1000 / 25 + 1;
    assert.ok(distance <= allowed, `burst movement traveled ${distance} tiles; elapsed time permits ${allowed}`);
    await waitFor(async () => (await position()).x > origin.x, 'a legitimate route advances');
  });
});

test('ground network accepts Stop and reroute rooted at the next predicted waypoint', { timeout: 20000 }, async () => {
  const points = line(origin, 1, 0, 10);
  assert.ok(valid(points));
  await withServer(origin, async ({ sync, position }) => {
    await sync(walk(points));
    await delay(40);
    await sync(walk(points.slice(1, 5)), stop(points[1]));
    await waitFor(async () => (await position()).x === points[1].x, 'the remaining part of the first step settles');
    await delay(250);
    assert.deepEqual(await position(), points[1], 'Stop truncates the route at its validated next waypoint');
    await sync(walk(points.slice(1, 5)));
    await waitFor(async () => (await position()).x === points[4].x, 'walking resumes from the stopped waypoint');
    assert.deepEqual(await position(), points[4]);
  });
});
