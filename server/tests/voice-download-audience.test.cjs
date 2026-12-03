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
async function waitFor(predicate, label, timeout = 7000) {
  const deadline = Date.now() + timeout;
  while (!predicate()) {
    if (Date.now() > deadline) assert.fail('Timed out: ' + label);
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

// A sequential voice id must not be a key: only the people who received the
// message may fetch its bytes, even inside the same world channel.
test('voice download is limited to the audience that received the message', { timeout: 25000 }, async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mct-voice-audience-'));
  const spec = [
    { id: 130001, name: 'NearA', scene: 20001, x: 85, y: 92 },
    { id: 130002, name: 'NearB', scene: 20001, x: 86, y: 92 },
    { id: 130003, name: 'FarC', scene: 20002, x: 40, y: 40 },
  ];
  const roles = spec.map(r => ({ ...r, account: 'voice-audience-' + r.id, party: 1, sex: 0,
    head: 10, body: 158, level: 30, copper: 10000, wallet: { gold: 50, locked: 0 },
    combat: { hp: 1000, mp: 500, pp: 100, buffs: {}, cooldowns: {}, castUntil: 0 },
    inventory: { pages: 1, cooldown: 0, originalCatalogVersion: 1, slots: [] } }));
  const clients = [], faults = [];
  let child, port, serial = 0, diagnostics = '';
  try {
    const stateFile = path.join(directory, 'state.json');
    await fs.writeFile(stateFile, JSON.stringify({ next: 130010, roles }));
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
    }

    // Chat echoes back to the sender, so each client can order its own packets
    // without depending on scene-shared broadcasts.
    async function syncOne(client) {
      const marker = 'voice-audience-barrier-' + ++serial;
      const before = client.events.length;
      client.socket.send(frame(4, w => w.u8(0).str(marker)));
      await waitFor(() => client.events.slice(before).some(p => p.id === 108 && p.body.includes(marker)),
        'chat barrier');
      if (faults.length) throw faults[0];
      return client.events.slice(before);
    }

    const [a, b, c] = clients;
    const init = (nonce, channel, size = 8) => frame(2320,
      w => w.u32(nonce).u8(channel).str('').u16(1000).u32(size));
    const chunk = (nonce, offset, audio) => frame(2321, w => w.u32(nonce).u32(offset).raw(Buffer.from(audio)));
    const voiceIdOf = events => {
      const ack = events.find(p => p.id === 2341 && p.body[4] === 0);
      assert.ok(ack, 'upload completed'); return ack.body.readUInt32BE(5);
    };

    // Channel 1 = current scene. C sits in another scene and never received it.
    a.socket.send(Buffer.concat([init(1, 1), chunk(1, 0, 'abcdefgh')]));
    const nearId = voiceIdOf(await syncOne(a));

    a.socket.send(frame(2322, w => w.u32(nearId)));
    const senderEvents = await syncOne(a);
    assert.ok(senderEvents.some(p => p.id === 2343), 'the sender is part of the audience');

    b.socket.send(frame(2322, w => w.u32(nearId)));
    const peerEvents = await syncOne(b);
    assert.equal(Buffer.concat(peerEvents.filter(p => p.id === 2343).map(p => p.body.subarray(12))).toString(),
      'abcdefgh', 'a scene peer can fetch the audio');

    c.socket.send(frame(2322, w => w.u32(nearId)));
    const outsiderEvents = await syncOne(c);
    assert.equal(outsiderEvents.some(p => p.id === 2343), false, 'another scene must not fetch the audio');
    const denied = outsiderEvents.find(p => p.id === 2344);
    assert.ok(denied); assert.equal(denied.body.readUInt32BE(0), nearId); assert.equal(denied.body[4], 1);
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
    assert.ok(path.basename(resolved).startsWith('mct-voice-audience-'));
    await fs.rm(resolved, { recursive: true, force: true });
  }
});
