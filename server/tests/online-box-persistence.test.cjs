const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { WebSocket } = require('ws');
const { Writer, frames } = require('../src/network/codec.cjs');

const root = path.resolve(__dirname, '../..');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
function frame(id, body = Buffer.alloc(0)) {
  const out = Buffer.alloc(6 + body.length);
  out.writeUInt16BE(out.length);
  out.writeInt32BE(id, 2);
  body.copy(out, 6);
  return out;
}
async function until(read) {
  for (let i = 0; i < 200; i++) {
    const value = read();
    if (value) return value;
    await delay(10);
  }
  throw Error('Timed out waiting for online-box packet');
}

test('HTTP/WS online-box cooldown survives graceful shutdown and actual server restart', { timeout: 20000 }, async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mct-box-restart-'));
  const state = path.join(dir, 'state.json');
  const adminToken = crypto.randomBytes(32).toString('hex');
  const sockets = [];
  let child, base, port;
  const start = async () => {
    child = spawn(process.execPath, ['-e', `
      const app = require('./server/src/app.cjs');
      app.server.on('listening', () => process.send({ port: app.server.address().port }));
      app.server.on('close', () => { if (process.connected) process.disconnect(); });
    `], {
      cwd: root,
      env: { ...process.env, HOST: '127.0.0.1', PORT: '0', MYSQL_URL: '', REDIS_URL: '',
        STATE_FILE: state, SAVE_INTERVAL_MS: '60000', ADMIN_SHUTDOWN_TOKEN: adminToken },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    child.stdout.resume();
    child.stderr.resume();
    const ready = await Promise.race([
      once(child, 'message'),
      once(child, 'exit').then(([code]) => { throw Error('Isolated server exited before ready: ' + code); }),
    ]);
    port = ready[0].port;
    base = `http://127.0.0.1:${port}`;
  };
  const api = async (route, body) => {
    const response = await fetch(base + '/api/' + route, {
      method: 'POST', signal: AbortSignal.timeout(3000),
      headers: { 'Content-Type': 'application/json', Connection: 'close' },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, 200);
    return response.json();
  };
  const connect = async (token, role) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    sockets.push(ws);
    const packets = [];
    ws.on('message', data => packets.push(...frames(data)));
    await once(ws, 'open');
    ws.send(frame(1, new Writer().u16(3).str(token).i32(role.id).bytes()));
    await until(() => packets.find(p => p.id === 102));
    ws.send(frame(2, new Writer().i32(role.scene).bytes()));
    await until(() => packets.find(p => p.id === 103));
    return {
      async box(id) {
        packets.length = 0;
        ws.send(frame(id));
        const packet = await until(() => packets.find(p => p.id === 552));
        assert.equal(packet.body.length, 5);
        return { has: packet.body[0], cd: packet.body.readInt32BE(1) };
      },
    };
  };
  const stop = async () => {
    const exited = once(child, 'exit');
    const response = await fetch(base + '/api/admin/shutdown', {
      method: 'POST', signal: AbortSignal.timeout(3000),
      headers: { Authorization: 'Bearer ' + adminToken, Connection: 'close' },
    });
    assert.equal(response.status, 200);
    assert.equal((await exited)[0], 0, 'server shuts down cleanly and flushes its checkpoint');
  };
  const count = (role, id) => role.inventory.slots.filter(it => it.id === id).reduce((n, it) => n + it.count, 0);

  try {
    await start();
    const login = await api('login', { account: 'box-restart-test' });
    const { role } = await api('role/create', { token: login.token, name: 'BoxRestart', party: 1, head: 10 });
    const first = await connect(login.token, role);
    assert.deepEqual(await first.box(533), { has: 1, cd: 0 });
    assert.deepEqual(await first.box(535), { has: 1, cd: 300 });
    await stop();

    const saved = JSON.parse(await fs.readFile(state, 'utf8')).roles.find(r => r.id === role.id);
    assert.ok(saved.onlineBoxNextAt > Date.now(), 'shutdown persisted the next eligible timestamp');
    assert.equal(count(saved, 30101), 5);
    assert.equal(count(saved, 30201), 5);

    await start();
    const relogin = await api('login', { account: 'box-restart-test' });
    const second = await connect(relogin.token, relogin.roles[0]);
    const status = await second.box(533);
    assert.equal(status.has, 1);
    assert.ok(status.cd > 0 && status.cd <= 300, 'query restores the remaining countdown');
    const rejected = await second.box(535);
    assert.ok(rejected.cd > 0 && rejected.cd <= status.cd, 'claim remains blocked after restart');
    await stop();

    const after = JSON.parse(await fs.readFile(state, 'utf8')).roles.find(r => r.id === role.id);
    assert.equal(after.onlineBoxNextAt, saved.onlineBoxNextAt, 'rejected claim does not restart the timer');
    assert.equal(count(after, 30101), 5, 'restart must not duplicate either reward');
    assert.equal(count(after, 30201), 5);
  } finally {
    for (const ws of sockets) ws.terminate();
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
    await fs.rm(dir, { recursive: true, force: true });
  }
});
