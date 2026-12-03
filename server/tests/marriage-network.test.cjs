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
  raw.writeUInt16BE(raw.length); raw.writeInt32BE(id, 2); body.copy(raw, 6);
  return raw;
}
async function waitFor(predicate, label) {
  const deadline = Date.now() + 10000;
  while (!await predicate()) {
    if (Date.now() > deadline) assert.fail('Timed out: ' + label);
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

test('marriage real app: disconnect hook, reconnect state, one spouse and persisted forced-divorce fee', { timeout: 30000 }, async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mct-marriage-network-'));
  const stateFile = path.join(directory, 'state.json');
  const roles = [1, 2, 3].map(n => ({ id: 100000 + n, account: 'marriage-network-' + n,
    name: ['Lang', 'Nuong', 'Khach'][n - 1], party: 1, sex: n === 2 ? 1 : 0,
    head: 10 + n, body: 158, level: 30, scene: 20001, x: 85 + n, y: 92,
    copper: 3000000, wallet: { gold: 50, locked: 0 },
    combat: { hp: 1000, mp: 500, pp: 100, buffs: {}, cooldowns: {}, castUntil: 0 },
    inventory: { pages: 1, originalCatalogVersion: 1, cooldown: 0, slots: [] },
  }));
  const sockets = [], faults = [];
  let child, port, diagnostics = '', serial = 0, shutdown;
  try {
    await fs.writeFile(stateFile, JSON.stringify({ next: 100004, roles }));
    const script = `
      const app = require('./server/src/app.cjs');
      app.server.once('listening', () => process.send({ port: app.server.address().port }));
      app.server.once('close', () => { if (process.connected) process.disconnect(); });
      process.on('message', message => { if (message.shutdown) app.shutdown(); });
    `;
    child = spawn(process.execPath, ['-e', script], { cwd: root,
      env: { ...process.env, HOST: '127.0.0.1', PORT: '0', STATE_FILE: stateFile,
        MYSQL_URL: '', REDIS_URL: '', TRAINING_DUMMY: '', SAVE_INTERVAL_MS: '60000', ADMIN_SHUTDOWN_TOKEN: '' },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    child.stdout.on('data', data => { diagnostics = (diagnostics + data).slice(-4000); });
    child.stderr.on('data', data => { diagnostics = (diagnostics + data).slice(-4000); });
    child.on('message', message => { if (message.port) port = message.port; });
    await waitFor(() => port || (child.exitCode !== null && assert.fail(diagnostics)), 'app startup');
    const api = async (route, body) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/${route}`, { method: 'POST',
        signal: AbortSignal.timeout(5000), headers: { 'content-type': 'application/json', connection: 'close' },
        body: JSON.stringify(body) });
      assert.equal(response.status, 200); return response.json();
    };
    const current = async client => (await api('role/list', { token: client.token })).roles.find(r => r.id === client.role.id);
    const connect = async role => {
      const { token } = await api('login', { account: role.account });
      const client = { role, token, events: [], socket: new WebSocket(`ws://127.0.0.1:${port}/ws`) };
      sockets.push(client);
      client.socket.on('error', error => faults.push(error));
      client.socket.on('message', bytes => {
        try { for (const p of frames(bytes)) client.events.push(p); }
        catch (error) { faults.push(error); }
      });
      await once(client.socket, 'open');
      client.socket.send(frame(1, w => w.u16(3).str(token).i32(role.id)));
      await waitFor(() => client.events.some(p => p.id === 102), 'scene entry');
      client.socket.send(frame(2, w => w.i32(role.scene)));
      await waitFor(() => client.events.some(p => p.id === 1190), 'ready');
      assert.ok(client.events.some(p => p.id === 898), 'app ready hook sends marriage self-state');
      return client;
    };
    const sync = async (client, ...commands) => {
      const before = client.events.length, marker = 'marriage-barrier-' + ++serial;
      client.socket.send(Buffer.concat([...commands, frame(4, w => w.u8(0).str(marker))]));
      await waitFor(() => client.events.slice(before).some(p => p.id === 108 && p.body.includes(marker)), 'ordered packet barrier');
      if (faults.length) throw faults[0];
      return client.events.slice(before);
    };
    const a = await connect(roles[0]), b = await connect(roles[1]), c = await connect(roles[2]);
    await sync(a, frame(885, w => w.i32(b.role.id).i32(101)));
    await waitFor(() => b.events.some(p => p.id === 886), 'incoming proposal');
    const beforeClose = b.events.length;
    a.socket.close(); await once(a.socket, 'close');
    await waitFor(() => b.events.slice(beforeClose).some(p => p.id === 112 && p.body.includes('ngắt kết nối')), 'production disconnect hook');
    const a2 = await connect(roles[0]);
    const stale = await sync(b, frame(887, w => w.i32(a.role.id).i32(101).u8(1)));
    assert.equal(stale.some(p => p.id === 888), false);
    assert.equal((await current(b)).spouse, undefined, 'reconnected proposer cannot revive the old invitation');

    const open = await sync(a2, frame(880, w => w.i32(b.role.id)));
    assert.ok(open.some(p => p.id === 881));
    await sync(a2, frame(885, w => w.i32(b.role.id).i32(101)));
    await sync(c, frame(885, w => w.i32(b.role.id).i32(102)));
    const married = await sync(b, frame(887, w => w.i32(a.role.id).i32(101).u8(1)),
      frame(887, w => w.i32(c.role.id).i32(102).u8(1)));
    assert.equal(married.filter(p => p.id === 888).length, 1);
    assert.equal((await current(a2)).spouse.id, b.role.id);
    assert.equal((await current(b)).spouse.id, a.role.id);
    assert.equal((await current(c)).spouse, undefined);
    const viewed = await sync(a2, frame(889));
    assert.ok(viewed.some(p => p.id === 890 && p.body[4] === 2));

    b.socket.close(); await once(b.socket, 'close');
    const b2 = await connect(roles[1]);
    assert.equal(b2.events.findLast(p => p.id === 898).body.readInt32BE(0), a.role.id,
      'login restores the existing marriage instead of a stale single UI');
    const divorced = await sync(a2, frame(895, w => w.u8(1)));
    assert.ok(divorced.some(p => p.id === 896 && p.body.equals(Buffer.from([0]))));
    assert.equal((await current(a2)).copper, 1000000);
    assert.equal((await current(a2)).spouse, undefined);
    assert.equal((await current(b2)).spouse, undefined);
    assert.equal((await current(b2)).copper, 3000000);
    for (const client of sockets) client.socket.terminate();
    shutdown = once(child, 'exit'); child.send({ shutdown: true }); await shutdown;
    assert.equal(child.exitCode, 0, diagnostics);
    const saved = JSON.parse(await fs.readFile(stateFile, 'utf8'));
    assert.equal(saved.roles[0].copper, 1000000, 'shutdown checkpoint persists the fee');
    for (const role of saved.roles) assert.equal(role.spouse, undefined);
    assert.deepEqual(faults, []);
  } finally {
    for (const client of sockets) client.socket.terminate();
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = shutdown || once(child, 'exit');
      if (child.connected) child.send({ shutdown: true });
      const deadline = setTimeout(() => child.kill('SIGKILL'), 5000);
      try { await exited; } finally { clearTimeout(deadline); }
    }
    const resolved = path.resolve(directory);
    assert.equal(path.dirname(resolved), path.resolve(os.tmpdir()));
    assert.ok(path.basename(resolved).startsWith('mct-marriage-network-'));
    await fs.rm(resolved, { recursive: true, force: true });
  }
});
