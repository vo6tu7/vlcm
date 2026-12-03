const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
async function start(adminToken = '') {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mct-admin-'));
  const child = spawn(process.execPath, ['-e', `
    const app = require('./server/src/app.cjs');
    app.server.on('listening', () => process.send({ port: app.server.address().port }));
    app.server.on('close', () => { if (process.connected) process.disconnect(); });
    process.on('message', message => { if (message === 'stop') app.shutdown(); });
  `], {
    cwd: root,
    env: { ...process.env, HOST: '127.0.0.1', PORT: '0', MYSQL_URL: '', REDIS_URL: '',
      STATE_FILE: path.join(dir, 'state.json'), ADMIN_SHUTDOWN_TOKEN: adminToken },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  child.stdout.resume();
  child.stderr.resume();
  const [{ port }] = await once(child, 'message');
  const base = `http://127.0.0.1:${port}`;
  return {
    child,
    async post(route, body = {}, bearer) {
      return fetch(base + route, { method: 'POST', signal: AbortSignal.timeout(3000),
        headers: { 'Content-Type': 'application/json', Connection: 'close',
          ...(bearer ? { Authorization: 'Bearer ' + bearer } : {}) },
        body: JSON.stringify(body) });
    },
    async healthy() { return (await fetch(base + '/healthz', { signal: AbortSignal.timeout(3000) })).status; },
    async close() {
      if (child.exitCode === null && child.signalCode === null) {
        const exited = once(child, 'exit');
        const timer = setTimeout(() => child.kill(), 4000);
        try { if (child.connected) child.send('stop'); else child.kill(); await exited; }
        finally { clearTimeout(timer); }
      }
      await fs.rm(dir, { recursive: true, force: true });
    },
  };
}

test('HTTP shutdown is disabled by default and cannot be enabled by a player session', { timeout: 12000 }, async () => {
  const app = await start();
  try {
    assert.equal((await app.post('/api/admin/shutdown')).status, 404);
    const login = await (await app.post('/api/login', { account: 'admin-disabled-test' })).json();
    assert.equal((await app.post('/lapi/admin/shutdown', {}, login.token)).status, 404);
    assert.equal(await app.healthy(), 200);
  } finally { await app.close(); }
});

test('HTTP shutdown requires the separate configured admin credential', { timeout: 12000 }, async () => {
  const secret = crypto.randomBytes(32).toString('hex');
  const app = await start(secret);
  try {
    const login = await (await app.post('/api/login', { account: 'admin-token-test' })).json();
    for (const bearer of [undefined, 'wrong', secret.slice(0, -1) + (secret.endsWith('0') ? '1' : '0'), login.token]) {
      assert.equal((await app.post('/api/admin/shutdown', {}, bearer)).status, 403);
    }
    assert.equal((await app.post('/api/admin/shutdown', { token: secret })).status, 403);
    assert.equal(await app.healthy(), 200);
    const exited = once(app.child, 'exit');
    const response = await app.post('/api/admin/shutdown', {}, secret);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
    assert.equal((await exited)[0], 0);
  } finally { await app.close(); }
});
