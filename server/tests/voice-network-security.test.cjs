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
async function waitFor(predicate, label) {
  const deadline = Date.now() + 7000;
  while (!predicate()) {
    if (Date.now() > deadline) assert.fail('Timed out: ' + label);
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

test('voice real app: private bytes stay private, socket nonces are independent, and overlap cannot complete early', { timeout: 25000 }, async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mct-voice-security-'));
  const roles = [1, 2, 3].map(n => ({ id: 120000 + n, account: 'voice-security-' + n,
    name: ['VoiceA', 'VoiceB', 'VoiceC'][n - 1], party: 1, sex: 0, head: 10, body: 158,
    level: 30, scene: 20001, x: 85 + n, y: 92, copper: 10000, wallet: { gold: 50, locked: 0 },
    combat: { hp: 1000, mp: 500, pp: 100, buffs: {}, cooldowns: {}, castUntil: 0 },
    inventory: { pages: 1, cooldown: 0, originalCatalogVersion: 1, slots: [] },
  }));
  const clients = [], faults = [];
  let child, port, serial = 0, diagnostics = '';
  try {
    const stateFile = path.join(directory, 'state.json');
    await fs.writeFile(stateFile, JSON.stringify({ next: 120004, roles }));
    child = spawn(process.execPath, ['-e', `
      const app = require('./server/src/app.cjs');
      app.server.once('listening', () => process.send({ port: app.server.address().port }));
      app.server.once('close', () => { if (process.connected) process.disconnect(); });
      process.on('message', message => { if (message.stop) app.shutdown(); });
    `], { cwd: root, env: { ...process.env, HOST: '127.0.0.1', PORT: '0', STATE_FILE: stateFile,
      MYSQL_URL: '', REDIS_URL: '', TRAINING_DUMMY: '', ADMIN_SHUTDOWN_TOKEN: '', SAVE_INTERVAL_MS: '60000' },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    child.stdout.on('data', data => { diagnostics = (diagnostics + data).slice(-3000); });
    child.stderr.on('data', data => { diagnostics = (diagnostics + data).slice(-3000); });
    child.on('message', message => { if (message.port) port = message.port; });
    await waitFor(() => port || (child.exitCode !== null && assert.fail(diagnostics)), 'app startup');
    for (const role of roles) {
      const response = await fetch(`http://127.0.0.1:${port}/api/login`, { method: 'POST',
        signal: AbortSignal.timeout(4000), headers: { 'content-type': 'application/json', connection: 'close' },
        body: JSON.stringify({ account: role.account }) });
      assert.equal(response.status, 200); const { token } = await response.json();
      const client = { role, events: [], socket: new WebSocket(`ws://127.0.0.1:${port}/ws`) };
      clients.push(client);
      client.socket.on('error', error => faults.push(error));
      client.socket.on('message', raw => {
        try { client.events.push(...frames(raw)); } catch (error) { faults.push(error); }
      });
      await once(client.socket, 'open');
      client.socket.send(frame(1, w => w.u16(3).str(token).i32(role.id)));
      await waitFor(() => client.events.some(p => p.id === 102), 'login');
      client.socket.send(frame(2, w => w.i32(role.scene)));
      await waitFor(() => client.events.some(p => p.id === 1190), 'ready');
      assert.ok(client.events.some(p => p.id === 2340));
    }
    async function sync(actor, ...commands) {
      const marker = 'voice-barrier-' + ++serial, before = clients.map(c => c.events.length);
      actor.socket.send(Buffer.concat([...commands, frame(4, w => w.u8(0).str(marker))]));
      await waitFor(() => clients.every((c, i) => c.events.slice(before[i]).some(p =>
        p.id === 108 && p.body.includes(marker))), 'ordered packet barrier');
      if (faults.length) throw faults[0];
      return clients.map((c, i) => c.events.slice(before[i]));
    }
    const [a, b, c] = clients;
    const init = (nonce, channel = 0, target = '', size = 8) => frame(2320,
      w => w.u32(nonce).u8(channel).str(target).u16(1000).u32(size));
    const chunk = (nonce, offset, audio) => frame(2321, w => w.u32(nonce).u32(offset).raw(Buffer.from(audio)));
    const voiceId = events => {
      const ack = events.find(p => p.id === 2341 && p.body[4] === 0);
      assert.ok(ack, 'one completed upload'); return ack.body.readUInt32BE(5);
    };
    const privateId = voiceId((await sync(a, init(1, 2, b.role.name), chunk(1, 0, 'private!')))[0]);
    for (const outsider of [a, c]) {
      const events = (await sync(outsider, frame(2322, w => w.u32(privateId))))[clients.indexOf(outsider)];
      assert.equal(events.some(p => p.id === 2343), false);
      const error = events.find(p => p.id === 2344);
      assert.ok(error); assert.equal(error.body.readUInt32BE(0), privateId); assert.equal(error.body[4], 1);
    }
    const received = (await sync(b, frame(2322, w => w.u32(privateId))))[1];
    assert.equal(Buffer.concat(received.filter(p => p.id === 2343).map(p => p.body.subarray(12))).toString(), 'private!');

    await sync(a, init(123)); await sync(b, init(123));
    const aId = voiceId((await sync(a, chunk(123, 0, 'abcdefgh')))[0]);
    const bId = voiceId((await sync(b, chunk(123, 0, '12345678')))[1]);
    assert.notEqual(aId, bId);
    await sync(a, init(2));
    const partial = (await sync(a, chunk(2, 0, 'abcd'), chunk(2, 0, 'abcd')))[0];
    assert.equal(partial.some(p => p.id === 2341 && p.body[4] === 0), false);
    const completeId = voiceId((await sync(a, chunk(2, 4, 'efgh')))[0]);
    const audio = (await sync(c, frame(2322, w => w.u32(completeId))))[2];
    assert.equal(Buffer.concat(audio.filter(p => p.id === 2343).map(p => p.body.subarray(12))).toString(), 'abcdefgh');
    const oversized = (await sync(a, init(3, 0, '', 500 * 1024 + 1)))[0];
    assert.equal(oversized.find(p => p.id === 2341)?.body[4], 3);
    assert.deepEqual(faults, []);
  } finally {
    for (const client of clients) client.socket.terminate();
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit'), deadline = setTimeout(() => child.kill('SIGKILL'), 5000);
      try { if (child.connected) child.send({ stop: true }); else child.kill('SIGKILL'); await exited; }
      finally { clearTimeout(deadline); }
    }
    const resolved = path.resolve(directory);
    assert.equal(path.dirname(resolved), path.resolve(os.tmpdir()));
    assert.ok(path.basename(resolved).startsWith('mct-voice-security-'));
    await fs.rm(resolved, { recursive: true, force: true });
  }
});
