const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
async function waitFor(predicate, label, timeout = 8000) {
  const deadline = Date.now() + timeout;
  while (!predicate()) {
    if (Date.now() > deadline) assert.fail('Timed out: ' + label);
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

// A full session store used to throw inside the login handler and surface as a
// 500. It must answer 429 instead, and keep serving the sessions it already has.
test('a full session store answers 429 instead of crashing the login', { timeout: 20000 }, async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mct-session-capacity-'));
  let child, port, diagnostics = '';
  try {
    child = spawn(process.execPath, ['-e', `
      const app = require('./server/src/app.cjs');
      app.server.once('listening', () => process.send({ port: app.server.address().port }));
      app.server.once('close', () => { if (process.connected) process.disconnect(); });
      process.on('message', message => { if (message.stop) app.shutdown(); });
    `], { cwd: root, env: { ...process.env, HOST: '127.0.0.1', PORT: '0',
      STATE_FILE: path.join(directory, 'state.json'), MYSQL_URL: '', REDIS_URL: '',
      TRAINING_DUMMY: '', ADMIN_SHUTDOWN_TOKEN: '', SAVE_INTERVAL_MS: '60000',
      SESSION_LIMIT: '1' },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    child.stdout.on('data', data => { diagnostics = (diagnostics + data).slice(-3000); });
    child.stderr.on('data', data => { diagnostics = (diagnostics + data).slice(-3000); });
    child.on('message', message => { if (message.port) port = message.port; });
    await waitFor(() => port || (child.exitCode !== null && assert.fail(diagnostics)), 'app startup');

    const post = async (route, body) => {
      const response = await fetch(`http://127.0.0.1:${port}${route}`, { method: 'POST',
        signal: AbortSignal.timeout(4000), headers: { 'content-type': 'application/json', connection: 'close' },
        body: JSON.stringify(body) });
      return { status: response.status, body: await response.json() };
    };

    const first = await post('/api/login', { account: 'capacity-a' });
    assert.equal(first.status, 200);
    assert.ok(first.body.token);

    const second = await post('/api/login', { account: 'capacity-b' });
    assert.equal(second.status, 429, 'a full store must answer 429, not 500');
    assert.equal(second.body.ok, false);
    assert.equal(second.body.error, 'capacity');

    // The first session is untouched and still works.
    const stillValid = await post('/api/role/list', { token: first.body.token });
    assert.equal(stillValid.status, 200);

    const health = await fetch(`http://127.0.0.1:${port}/healthz`, { signal: AbortSignal.timeout(4000) });
    assert.equal(health.status, 200, 'the server is still healthy after a rejected login');
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit'), deadline = setTimeout(() => child.kill('SIGKILL'), 5000);
      try { if (child.connected) child.send({ stop: true }); else child.kill('SIGKILL'); await exited; }
      finally { clearTimeout(deadline); }
    }
    await fs.rm(directory, { recursive: true, force: true });
  }
});
