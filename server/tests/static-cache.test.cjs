const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const cacheDir = path.join(root, 'client/cdn-mct.tepaylink.vn/h5/__cache');
async function waitFor(predicate, label, timeout = 8000) {
  const deadline = Date.now() + timeout;
  while (!predicate()) {
    if (Date.now() > deadline) assert.fail('Timed out: ' + label);
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

// Assets used to be re-read and re-rewritten on every request. They are cached
// by mtime and served with an ETag so the browser can revalidate for free.
test('static assets are cached and revalidated with ETag', { timeout: 20000 }, async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mct-static-cache-'));
  let child, port, diagnostics = '';
  try {
    child = spawn(process.execPath, ['-e', `
      const app = require('./server/src/app.cjs');
      app.server.once('listening', () => process.send({ port: app.server.address().port }));
      app.server.once('close', () => { if (process.connected) process.disconnect(); });
      process.on('message', message => { if (message.stop) app.shutdown(); });
    `], { cwd: root, env: { ...process.env, HOST: '127.0.0.1', PORT: '0',
      STATE_FILE: path.join(directory, 'state.json'), MYSQL_URL: '', REDIS_URL: '',
      TRAINING_DUMMY: '', ADMIN_SHUTDOWN_TOKEN: '', SAVE_INTERVAL_MS: '60000' },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    child.stdout.on('data', data => { diagnostics = (diagnostics + data).slice(-3000); });
    child.stderr.on('data', data => { diagnostics = (diagnostics + data).slice(-3000); });
    child.on('message', message => { if (message.port) port = message.port; });
    await waitFor(() => port || (child.exitCode !== null && assert.fail(diagnostics)), 'app startup');

    const get = async (route, etag) => {
      const response = await fetch(`http://127.0.0.1:${port}${route}`, { signal: AbortSignal.timeout(8000),
        headers: etag ? { 'if-none-match': etag } : {} });
      return { status: response.status, etag: response.headers.get('etag'),
        type: response.headers.get('content-type'), cache: response.headers.get('cache-control'),
        body: await response.text() };
    };

    const page = await get('/choi/');
    assert.equal(page.status, 200);
    assert.equal(page.type, 'text/html');
    assert.ok(page.etag, 'the response must carry an ETag');
    assert.equal(page.cache, 'no-cache', 'html is revalidated, not blindly cached');

    const revalidated = await get('/choi/', page.etag);
    assert.equal(revalidated.status, 304, 'a matching ETag returns 304');
    assert.equal(revalidated.body, '');

    const script = await get('/cdn/v/7c1bebf98598/src/main.js');
    assert.equal(script.status, 200);
    assert.equal(script.type, 'text/javascript');
    assert.ok(script.body.length > 1000);
    assert.equal((await get('/cdn/v/7c1bebf98598/src/main.js', script.etag)).status, 304);

    // A changed file invalidates the cached entry through its mtime and size.
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(path.join(cacheDir, 'a.txt'), 'v1');
    const first = await get('/cdn/__cache/a.txt');
    assert.equal(first.status, 200);
    assert.equal(first.body, 'v1');
    assert.equal((await get('/cdn/__cache/a.txt', first.etag)).status, 304);

    await fs.writeFile(path.join(cacheDir, 'a.txt'), 'v2-longer');
    const second = await get('/cdn/__cache/a.txt', first.etag);
    assert.equal(second.status, 200, 'a stale ETag must not serve the old body');
    assert.equal(second.body, 'v2-longer');
    assert.notEqual(second.etag, first.etag);
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit'), deadline = setTimeout(() => child.kill('SIGKILL'), 5000);
      try { if (child.connected) child.send({ stop: true }); else child.kill('SIGKILL'); await exited; }
      finally { clearTimeout(deadline); }
    }
    await fs.rm(cacheDir, { recursive: true, force: true });
    await fs.rm(directory, { recursive: true, force: true });
  }
});
