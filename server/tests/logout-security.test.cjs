const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { WebSocket } = require('ws');
const { Sessions } = require('../src/session/sessions.cjs');
const { RedisSessions } = require('../src/cache/redis-sessions.cjs');
const { Writer, frames } = require('../src/network/codec.cjs');

const root = path.resolve(__dirname, '../..');
const tokenA = 'a'.repeat(48), tokenB = 'b'.repeat(48);

test('memory session delete revokes only the requested token and is idempotent', () => {
  const sessions = new Sessions(60000);
  sessions.set(tokenA, 'alice'); sessions.set(tokenB, 'bob');
  assert.equal(typeof sessions.delete, 'function');
  assert.equal(sessions.delete(tokenA), true);
  assert.equal(sessions.get(tokenA), undefined);
  assert.equal(sessions.expiresAt(tokenA), 0);
  assert.equal(sessions.get(tokenB), 'bob');
  assert.equal(sessions.delete(tokenA), false);
  for (const invalid of [undefined, null, '', {}, [], 123, 'missing']) {
    assert.equal(sessions.delete(invalid), false);
  }
  assert.equal(sessions.get(tokenB), 'bob');
});

test('Redis session delete uses a hashed DEL key and preserves other tokens without a real server', async () => {
  const entries = new Map(), deleted = [], prefix = 'logout-audit:';
  const fakeRedis = {
    async set(key, account, options) { entries.set(key, { account, expires: Date.now() + options.PX }); },
    async get(key) { return entries.get(key)?.account ?? null; },
    async del(key) { deleted.push(key); return Number(entries.delete(key)); },
    async pTTL(key) { return entries.has(key) ? entries.get(key).expires - Date.now() : -2; },
  };
  const sessions = new RedisSessions(fakeRedis, 60000, prefix);
  await sessions.set(tokenA, 'alice'); await sessions.set(tokenB, 'bob');
  assert.equal(typeof sessions.delete, 'function');
  assert.equal(await sessions.delete(tokenA), true);
  assert.deepEqual(deleted, [prefix + createHash('sha256').update(tokenA).digest('hex')]);
  assert.equal(await sessions.get(tokenA), undefined);
  assert.equal(await sessions.get(tokenB), 'bob');
  assert.equal(await sessions.delete(tokenA), false);
  for (const invalid of [undefined, null, '', {}, [], 123, 'missing']) {
    assert.equal(await sessions.delete(invalid), false);
  }
  assert.equal(deleted.length, 2, 'invalid tokens must not reach DEL');
  assert.equal(await sessions.get(tokenB), 'bob');
});

function frame(id, build) {
  const w = new Writer(); build?.(w);
  const body = w.bytes(), raw = Buffer.alloc(6 + body.length);
  raw.writeUInt16BE(raw.length); raw.writeInt32BE(id, 2); body.copy(raw, 6);
  return raw;
}
async function waitFor(predicate, label, timeout = 6000) {
  const deadline = Date.now() + timeout;
  while (!await predicate()) {
    if (Date.now() > deadline) assert.fail('Timed out: ' + label);
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

test('real app logout and forget revoke HTTP/WS access with exact-token scope and prevent login races', { timeout: 45000 }, async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mct-logout-security-'));
  const roles = Array.from({ length: 8 }, (_, i) => ({ id: 110001 + i, account: 'logout-security-' + i,
    name: 'Logout' + i, party: 1, sex: i % 2, head: 10, body: 158, level: 30,
    scene: 20001, x: 85, y: 92, copper: 10000, wallet: { gold: 50, locked: 0 },
    combat: { hp: 1000, mp: 500, pp: 100, buffs: {}, cooldowns: {}, castUntil: 0 },
    inventory: { pages: 1, cooldown: 0, originalCatalogVersion: 1, slots: [] },
  }));
  const sockets = [], ipc = [], faults = [];
  let child, port, serial = 0, diagnostics = '';
  try {
    const stateFile = path.join(directory, 'state.json');
    await fs.writeFile(stateFile, JSON.stringify({ next: 110009, roles }));
    const script = `
      const { Sessions } = require('./server/src/session/sessions.cjs');
      let hold = null, release = null;
      for (const method of ['get', 'expiresAt']) {
        const original = Sessions.prototype[method];
        Sessions.prototype[method] = function(token) {
          const result = original.call(this, token);
          if (!hold || hold.method !== method || hold.token !== token) return result;
          const id = hold.id; hold = null;
          process.send({ held: id });
          return new Promise(resolve => { release = () => { release = null; resolve(result); }; });
        };
      }
      const app = require('./server/src/app.cjs');
      app.server.once('listening', () => process.send({ port: app.server.address().port }));
      app.server.once('close', () => { if (process.connected) process.disconnect(); });
      process.on('message', message => {
        if (message.hold) { hold = message.hold; process.send({ armed: hold.id }); }
        if (message.release) release?.();
        if (message.stop) { release?.(); app.shutdown(); }
      });
    `;
    child = spawn(process.execPath, ['-e', script], { cwd: root,
      env: { ...process.env, HOST: '127.0.0.1', PORT: '0', STATE_FILE: stateFile,
        MYSQL_URL: '', REDIS_URL: '', ADMIN_SHUTDOWN_TOKEN: '', TRAINING_DUMMY: '',
        SESSION_TTL_MS: '60000', SAVE_INTERVAL_MS: '60000' },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    child.stdout.on('data', data => { diagnostics = (diagnostics + data).slice(-4000); });
    child.stderr.on('data', data => { diagnostics = (diagnostics + data).slice(-4000); });
    child.on('message', message => { ipc.push(message); if (message.port) port = message.port; });
    await waitFor(() => port || (child.exitCode !== null && assert.fail(diagnostics)), 'app startup');
    const post = async (route, body = {}, bearer) => {
      const response = await fetch(`http://127.0.0.1:${port}${route}`, { method: 'POST',
        signal: AbortSignal.timeout(4000), headers: { 'content-type': 'application/json', connection: 'close',
          ...(bearer === undefined ? {} : { authorization: 'Bearer ' + bearer }) }, body: JSON.stringify(body) });
      return { status: response.status, body: await response.json() };
    };
    const login = async role => {
      const result = await post('/api/login', { account: role.account });
      assert.equal(result.status, 200); assert.ok(result.body.token);
      return result.body.token;
    };
    const open = async (token, role, sendHello = true) => {
      const client = { token, role, events: [], socket: new WebSocket(`ws://127.0.0.1:${port}/ws`) };
      sockets.push(client);
      client.socket.on('error', error => faults.push(error));
      client.socket.on('message', raw => {
        try { client.events.push(...frames(raw)); } catch (error) { faults.push(error); }
      });
      client.closed = new Promise(resolve => client.socket.once('close', (code, reason) => {
        client.closeResult = { code, reason: reason.toString() }; resolve(client.closeResult);
      }));
      await once(client.socket, 'open');
      client.hello = () => client.socket.send(frame(1, w => w.u16(3).str(token).i32(role.id)));
      if (sendHello) client.hello();
      return client;
    };
    const connect = async (token, role) => {
      const client = await open(token, role);
      await waitFor(() => client.events.some(p => p.id === 102) || client.closeResult, 'WS authentication');
      assert.equal(client.closeResult, undefined, 'valid token must open a game session');
      client.socket.send(frame(2, w => w.i32(role.scene)));
      await waitFor(() => client.events.some(p => p.id === 1190), 'WS ready');
      return client;
    };
    const denied = async token => {
      for (const prefix of ['/api', '/lapi']) {
        const bodyAuth = await post(prefix + '/role/list', { token });
        assert.equal(bodyAuth.status, 401, 'revoked body token must be denied by ' + prefix);
        const headerAuth = await post(prefix + '/role/list', {}, token);
        assert.equal(headerAuth.status, 401, 'revoked Bearer token must be denied by ' + prefix);
      }
    };
    const survivor = await connect(await login(roles[0]), roles[0]);
    const survives = async () => {
      assert.equal((await post('/api/role/list', {}, survivor.token)).status, 200);
      assert.equal(survivor.socket.readyState, WebSocket.OPEN);
      const marker = 'survivor-' + ++serial, before = survivor.events.length;
      survivor.socket.send(frame(4, w => w.u8(0).str(marker)));
      await waitFor(() => survivor.events.slice(before).some(p => p.id === 108 && p.body.includes(marker)), 'other session still operates');
    };
    const logoutCases = [
      { name: '/api/logout uses Bearer header', route: '/api/logout', bearer: true },
      { name: '/lapi/forget uses Bearer header', route: '/lapi/forget', bearer: true },
      { name: '/api/forget preserves legacy body token support', route: '/api/forget', bearer: false },
      { name: '/lapi/logout authenticates the header before a conflicting body token', route: '/lapi/logout', bearer: true, conflict: true },
    ];
    let nextRole = 1;
    for (const scenario of logoutCases) await t.test(scenario.name, async () => {
      const role = roles[nextRole++], token = await login(role), client = await connect(token, role);
      const result = await post(scenario.route, scenario.conflict ? { token: survivor.token }
        : scenario.bearer ? {} : { token }, scenario.bearer ? token : undefined);
      assert.equal(result.status, 200); assert.deepEqual(result.body, { ok: true });
      await denied(token);
      await waitFor(() => client.closeResult, 'logout closes the authenticated socket', 1500);
      assert.equal(client.closeResult.code, 1008);
      const reconnect = await open(token, role);
      await waitFor(() => reconnect.closeResult || reconnect.events.some(p => p.id === 101), 'revoked token reconnect');
      assert.equal(reconnect.closeResult?.code, 1008, 'revoked token must fail binary login');
      await survives();
    });

    for (const method of ['get', 'expiresAt']) await t.test(`logout wins when binary login is suspended during ${method}`, async () => {
      const role = roles[nextRole++], token = await login(role), id = method + '-' + serial++;
      child.send({ hold: { method, token, id } });
      await waitFor(() => ipc.some(message => message.armed === id), 'arm authentication delay');
      const client = await open(token, role);
      await waitFor(() => ipc.some(message => message.held === id), 'login reached delayed authentication');
      try {
        const result = await post('/api/logout', {}, token);
        assert.equal(result.status, 200); assert.deepEqual(result.body, { ok: true });
      } finally { child.send({ release: true }); }
      await waitFor(() => client.closeResult || client.events.some(p => p.id === 101), 'racing login settled');
      assert.equal(client.closeResult?.code, 1008, 'logout must invalidate an in-flight login using stale store results');
      assert.equal(client.events.some(p => p.id === 101), false, 'revoked login must not receive a success packet');
      await denied(token);
      await survives();
    });
    assert.deepEqual(faults, []);
  } finally {
    for (const client of sockets) client.socket.terminate();
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      const kill = setTimeout(() => child.kill('SIGKILL'), 5000);
      try { if (child.connected) child.send({ stop: true }); else child.kill('SIGKILL'); await exited; }
      finally { clearTimeout(kill); }
    }
    const resolved = path.resolve(directory);
    assert.equal(path.dirname(resolved), path.resolve(os.tmpdir()));
    assert.ok(path.basename(resolved).startsWith('mct-logout-security-'));
    await fs.rm(resolved, { recursive: true, force: true });
  }
});
