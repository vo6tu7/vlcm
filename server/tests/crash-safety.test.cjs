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

// The 2-second title timer and the 30-second x2 timer used to run unguarded:
// one exception there killed the process and every connected player with it.
test('background timers and stray exceptions cannot stop the server', { timeout: 20000 }, async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mct-crash-safety-'));
  let child, port, info, simulated = false, diagnostics = '';
  try {
    child = spawn(process.execPath, ['-e', `
      const app = require('./server/src/app.cjs');
      app.server.once('listening', () => process.send({ port: app.server.address().port,
        uncaught: process.listenerCount('uncaughtException'),
        rejection: process.listenerCount('unhandledRejection') }));
      app.server.once('close', () => { if (process.connected) process.disconnect(); });
      process.on('message', message => {
        if (message.simulate) {
          process.emit('uncaughtException', new Error('simulated timer failure'));
          process.emit('unhandledRejection', new Error('simulated rejection'), Promise.resolve());
          process.send({ simulated: true, alive: true });
        }
        if (message.stop) app.shutdown();
      });
    `], { cwd: root, env: { ...process.env, HOST: '127.0.0.1', PORT: '0',
      STATE_FILE: path.join(directory, 'state.json'), MYSQL_URL: '', REDIS_URL: '',
      TRAINING_DUMMY: '', ADMIN_SHUTDOWN_TOKEN: '', SAVE_INTERVAL_MS: '60000' },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    child.stdout.on('data', data => { diagnostics = (diagnostics + data).slice(-3000); });
    child.stderr.on('data', data => { diagnostics = (diagnostics + data).slice(-3000); });
    child.on('message', message => {
      if (message.port) { port = message.port; info = message; }
      if (message.simulated) simulated = true;
    });
    await waitFor(() => port || (child.exitCode !== null && assert.fail(diagnostics)), 'app startup');

    assert.ok(info.uncaught >= 1, 'an uncaughtException handler must be installed');
    assert.ok(info.rejection >= 1, 'an unhandledRejection handler must be installed');

    child.send({ simulate: true });
    await waitFor(() => simulated || child.exitCode !== null, 'simulated exception');
    await new Promise(resolve => setTimeout(resolve, 150));
    assert.equal(child.exitCode, null, 'the process must survive a simulated exception');

    const health = await fetch(`http://127.0.0.1:${port}/healthz`, { signal: AbortSignal.timeout(4000) });
    assert.equal(health.status, 200, 'the server keeps answering after the exception');
    const body = await health.json();
    assert.equal(body.ok, true);

    // The 2-second title timer must still be alive: wait past one tick and ask again.
    await new Promise(resolve => setTimeout(resolve, 2200));
    assert.equal(child.exitCode, null, 'the timer loop is still running');
    const again = await fetch(`http://127.0.0.1:${port}/healthz`, { signal: AbortSignal.timeout(4000) });
    assert.equal(again.status, 200);
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit'), deadline = setTimeout(() => child.kill('SIGKILL'), 5000);
      try { if (child.connected) child.send({ stop: true }); else child.kill('SIGKILL'); await exited; }
      finally { clearTimeout(deadline); }
    }
    await fs.rm(directory, { recursive: true, force: true });
  }
});
