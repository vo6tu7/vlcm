const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { WebSocket } = require('ws');
const { Writer, frames } = require('../src/network/codec.cjs');

const root = path.resolve(__dirname, '../..');
function frame(id, build) {
  const w = new Writer(); build?.(w);
  const body = w.bytes(), raw = Buffer.alloc(6 + body.length);
  raw.writeUInt16BE(raw.length); raw.writeInt32BE(id, 2); body.copy(raw, 6); return raw;
}
async function waitFor(predicate, label, timeout = 8000) {
  const deadline = Date.now() + timeout;
  while (!predicate()) {
    if (Date.now() > deadline) assert.fail('Timed out: ' + label);
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

// Layout of an entity inside S103: u32 id, u8 kind, str name, i32 flag, i32 body,
// u8 sex, u16 level, i16 x, i16 y, u8 dir, i32 hp, i32 maxHp, u8 tail.
function entityFromEnter(body) {
  let p = 2; // u16 entity count
  const id = body.readUInt32BE(p); p += 4;
  p += 1; // kind
  const nameLength = body.readUInt16BE(p); p += 2 + nameLength;
  p += 4 + 4 + 1 + 2 + 2 + 2 + 1; // flag, body, sex, level, x, y, dir
  return { id, hp: body.readInt32BE(p), maxHp: body.readInt32BE(p + 4) };
}

test('other players see the real health bar, not a fixed 1000/1000', { timeout: 20000 }, async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mct-entity-hp-'));
  const roles = [
    { id: 140001, account: 'hp-wounded', name: 'Wounded', party: 1, sex: 0, head: 10, body: 158,
      level: 30, scene: 20001, x: 85, y: 92, copper: 10000, wallet: { gold: 50, locked: 0 },
      combat: { hp: 777, mp: 500, pp: 100, buffs: {}, cooldowns: {}, castUntil: 0 },
      inventory: { pages: 1, cooldown: 0, originalCatalogVersion: 1, slots: [] } },
    { id: 140002, account: 'hp-watcher', name: 'Watcher', party: 1, sex: 0, head: 10, body: 158,
      level: 1, scene: 20001, x: 95, y: 92, copper: 10000, wallet: { gold: 50, locked: 0 },
      combat: { hp: 1000, mp: 500, pp: 100, buffs: {}, cooldowns: {}, castUntil: 0 },
      inventory: { pages: 1, cooldown: 0, originalCatalogVersion: 1, slots: [] } },
  ];
  const sockets = [];
  let child, port, diagnostics = '';
  try {
    const stateFile = path.join(directory, 'state.json');
    await fs.writeFile(stateFile, JSON.stringify({ next: 140010, roles }));
    child = spawn(process.execPath, ['-e', `
      const app = require('./server/src/app.cjs');
      app.server.once('listening', () => process.send({ port: app.server.address().port }));
      app.server.once('close', () => { if (process.connected) process.disconnect(); });
      process.on('message', message => { if (message.stop) app.shutdown(); });
    `], { cwd: root, env: { ...process.env, HOST: '127.0.0.1', PORT: '0', STATE_FILE: stateFile,
      MYSQL_URL: '', REDIS_URL: '', TRAINING_DUMMY: '', ADMIN_SHUTDOWN_TOKEN: '', SAVE_INTERVAL_MS: '60000' },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    child.stdout.on('data', data => { diagnostics = (diagnostics + data).slice(-3000); });
    child.stderr.on('data', data => { diagnostics = (diagnostics + data).slice(-3000); });
    child.on('message', message => { if (message.port) port = message.port; });
    await waitFor(() => port || (child.exitCode !== null && assert.fail(diagnostics)), 'app startup');

    const connect = async role => {
      const response = await fetch(`http://127.0.0.1:${port}/api/login`, { method: 'POST',
        signal: AbortSignal.timeout(4000), headers: { 'content-type': 'application/json', connection: 'close' },
        body: JSON.stringify({ account: role.account }) });
      const { token } = await response.json();
      const client = { role, events: [], socket: new WebSocket(`ws://127.0.0.1:${port}/ws`) };
      sockets.push(client);
      client.socket.on('message', raw => {
        try { client.events.push(...frames(raw)); } catch { /* ignore */ }
      });
      await once(client.socket, 'open');
      client.socket.send(frame(1, w => w.u16(3).str(token).i32(role.id)));
      await waitFor(() => client.events.some(p => p.id === 102), 'login');
      client.socket.send(frame(2, w => w.i32(role.scene)));
      await waitFor(() => client.events.some(p => p.id === 1190), 'ready');
      return client;
    };

    const wounded = await connect(roles[0]);
    const watcher = await connect(roles[1]);
    await waitFor(() => watcher.events.some(p => p.id === 103 && p.body.readUInt32BE(2) === roles[0].id),
      'watcher receives the wounded entity');
    const enter = watcher.events.find(p => p.id === 103 && p.body.readUInt32BE(2) === roles[0].id);
    const entity = entityFromEnter(enter.body);
    assert.equal(entity.id, roles[0].id);
    assert.equal(entity.hp, 777, 'current HP must travel with the entity');
    assert.ok(entity.maxHp > 2000, 'max HP must follow the level formula, got ' + entity.maxHp);
  } finally {
    for (const client of sockets) client.socket.terminate();
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit'), deadline = setTimeout(() => child.kill('SIGKILL'), 5000);
      try { if (child.connected) child.send({ stop: true }); else child.kill('SIGKILL'); await exited; }
      finally { clearTimeout(deadline); }
    }
    await fs.rm(directory, { recursive: true, force: true });
  }
});
