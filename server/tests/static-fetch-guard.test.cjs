const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const guardDir = path.join(root, 'client/cdn-mct.tepaylink.vn/h5/__guard');
async function waitFor(predicate, label, timeout = 8000) {
  const deadline = Date.now() + timeout;
  while (!predicate()) {
    if (Date.now() > deadline) assert.fail('Timed out: ' + label);
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

// The upstream CDN fallback used to fetch and write anything a URL asked for.
// It must stay a convenience for real assets, not a way to fill the disk.
test('static fallback only fetches known asset types with a bounded size', { timeout: 25000 }, async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mct-fetch-guard-'));
  let child, port, big = false, calls = [], diagnostics = '';
  try {
    child = spawn(process.execPath, ['-e', `
      let big = false; const calls = [];
      global.fetch = async url => {
        calls.push(String(url));
        const size = big ? 9 * 1024 * 1024 : 4;
        return { ok: true, headers: { get: () => String(size) }, arrayBuffer: async () => Buffer.alloc(size, 65) };
      };
      const app = require('./server/src/app.cjs');
      app.server.once('listening', () => process.send({ port: app.server.address().port }));
      app.server.once('close', () => { if (process.connected) process.disconnect(); });
      process.on('message', message => {
        if (message.big !== undefined) big = message.big;
        if (message.calls) process.send({ calls: calls.length });
        if (message.stop) app.shutdown();
      });
    `], { cwd: root, env: { ...process.env, HOST: '127.0.0.1', PORT: '0',
      STATE_FILE: path.join(directory, 'state.json'), MYSQL_URL: '', REDIS_URL: '',
      TRAINING_DUMMY: '', ADMIN_SHUTDOWN_TOKEN: '', SAVE_INTERVAL_MS: '60000' },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    child.stdout.on('data', data => { diagnostics = (diagnostics + data).slice(-3000); });
    child.stderr.on('data', data => { diagnostics = (diagnostics + data).slice(-3000); });
    child.on('message', message => { if (message.port) port = message.port; });
    await waitFor(() => port || (child.exitCode !== null && assert.fail(diagnostics)), 'app startup');

    const get = async route => {
      const response = await fetch(`http://127.0.0.1:${port}${route}`, { signal: AbortSignal.timeout(8000) });
      return { status: response.status, body: await response.text() };
    };
    const callCount = async () => {
      const answered = once(child, 'message');
      child.send({ calls: true });
      for (;;) { const [message] = await answered; if (message.calls !== undefined) return message.calls; }
    };

    // 1. Unknown extension: never reaches the upstream CDN.
    assert.equal((await get('/cdn/__guard/evil.exe')).status, 404);
    assert.equal(await callCount(), 0, 'a non-asset extension must not trigger a fetch');
    await assert.rejects(fs.access(path.join(guardDir, 'evil.exe')));

    // 2. Real asset type, small body: fetched and cached on disk.
    child.send({ big: false });
    const small = await get('/cdn/__guard/ok.png');
    assert.equal(small.status, 200);
    assert.equal(small.body, 'AAAA');
    await fs.access(path.join(guardDir, 'ok.png'));
    assert.equal(await callCount(), 1);

    // 3. Same type but oversized: refused, nothing written.
    child.send({ big: true });
    assert.equal((await get('/cdn/__guard/big.png')).status, 404);
    await assert.rejects(fs.access(path.join(guardDir, 'big.png')), 'oversized body must not be cached');
    assert.equal(await callCount(), 2);
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit'), deadline = setTimeout(() => child.kill('SIGKILL'), 5000);
      try { if (child.connected) child.send({ stop: true }); else child.kill('SIGKILL'); await exited; }
      finally { clearTimeout(deadline); }
    }
    await fs.rm(guardDir, { recursive: true, force: true });
    await fs.rm(directory, { recursive: true, force: true });
  }
});
