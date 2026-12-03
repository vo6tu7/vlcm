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

test('chat drops a flood but refills for normal use', { timeout: 20000 }, async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mct-chat-limit-'));
  const role = { id: 170001, account: 'chat-flood', name: 'Flooder', party: 1, sex: 0, head: 10,
    body: 158, level: 10, scene: 20001, x: 85, y: 92, copper: 10000,
    wallet: { gold: 50, locked: 0 },
    combat: { hp: 1000, mp: 500, pp: 100, buffs: {}, cooldowns: {}, castUntil: 0 },
    inventory: { pages: 1, cooldown: 0, originalCatalogVersion: 1, slots: [] } };
  let child, socket, diagnostics = '', events = [];
  try {
    const stateFile = path.join(directory, 'state.json');
    await fs.writeFile(stateFile, JSON.stringify({ next: 170002, roles: [role] }));
    child = spawn(process.execPath, ['-e', `
      const app = require('./server/src/app.cjs');
      app.server.once('listening', () => process.send({ port: app.server.address().port }));
      app.server.once('close', () => { if (process.connected) process.disconnect(); });
      process.on('message', message => { if (message.stop) app.shutdown(); });
    `], { cwd: root, env: { ...process.env, HOST: '127.0.0.1', PORT: '0', STATE_FILE: stateFile,
      MYSQL_URL: '', REDIS_URL: '', TRAINING_DUMMY: '', ADMIN_SHUTDOWN_TOKEN: '', SAVE_INTERVAL_MS: '60000',
      CHAT_RATE: '2', CHAT_BURST: '3' },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    child.stdout.on('data', data => { diagnostics = (diagnostics + data).slice(-3000); });
    child.stderr.on('data', data => { diagnostics = (diagnostics + data).slice(-3000); });
    let port;
    child.on('message', message => { if (message.port) port = message.port; });
    await waitFor(() => port || (child.exitCode !== null && assert.fail(diagnostics)), 'app startup');

    const login = await fetch(`http://127.0.0.1:${port}/api/login`, { method: 'POST',
      signal: AbortSignal.timeout(4000), headers: { 'content-type': 'application/json', connection: 'close' },
      body: JSON.stringify({ account: role.account }) });
    const { token } = await login.json();
    socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    socket.on('message', raw => { try { events.push(...frames(raw)); } catch { /* ignore */ } });
    await once(socket, 'open');
    socket.send(frame(1, w => w.u16(3).str(token).i32(role.id)));
    await waitFor(() => events.some(p => p.id === 102), 'login');
    socket.send(frame(2, w => w.i32(role.scene)));
    await waitFor(() => events.some(p => p.id === 1190), 'ready');

    // Ten chats in one batch, then S370 as an ordering barrier (server answers S380).
    // With CHAT_BURST=3 only the first three may pass.
    const packets = [];
    for (let i = 0; i < 10; i++) packets.push(frame(4, w => w.u8(0).str('flood-' + i)));
    packets.push(frame(370));
    const before = events.length;
    socket.send(Buffer.concat(packets));
    await waitFor(() => events.slice(before).some(p => p.id === 380), 'sheet barrier');

    const echoes = events.slice(before).filter(p => p.id === 108);
    assert.equal(echoes.length, 3, 'only the burst may pass, got ' + echoes.length);
    const texts = echoes.map(p => p.body.toString('utf8'));
    assert.ok(texts.every(text => text.includes('flood-')), 'the dropped ones are the tail');

    // Tokens refill over time: CHAT_RATE=2 means two more after ~1.1s.
    await new Promise(resolve => setTimeout(resolve, 1100));
    const refill = events.length;
    socket.send(Buffer.concat([frame(4, w => w.u8(0).str('refill-1')), frame(4, w => w.u8(0).str('refill-2')),
      frame(370)]));
    await waitFor(() => events.slice(refill).some(p => p.id === 380), 'refill barrier');
    assert.equal(events.slice(refill).filter(p => p.id === 108).length, 2, 'the bucket refills');

    // Empty text and an unknown channel are dropped without echoing.
    const empty = events.length;
    socket.send(Buffer.concat([frame(4, w => w.u8(0).str('   ')), frame(4, w => w.u8(20).str('bad')),
      frame(370)]));
    await waitFor(() => events.slice(empty).some(p => p.id === 380), 'second barrier');
    assert.equal(events.slice(empty).filter(p => p.id === 108).length, 0);
  } finally {
    socket?.terminate();
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit'), deadline = setTimeout(() => child.kill('SIGKILL'), 5000);
      try { if (child.connected) child.send({ stop: true }); else child.kill('SIGKILL'); await exited; }
      finally { clearTimeout(deadline); }
    }
    await fs.rm(directory, { recursive: true, force: true });
  }
});
