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

// Blank names break chat targeting, duplicates break mail and quests, and an
// unknown party leaves the character without its level-1 starter skill.
test('character creation rejects blank or duplicate names and unknown party or head', { timeout: 20000 }, async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mct-role-create-'));
  let child, port, diagnostics = '';
  try {
    const stateFile = path.join(directory, 'state.json');
    await fs.writeFile(stateFile, JSON.stringify({ next: 150002, roles: [{
      id: 150001, account: 'role-create-owner', name: 'Trùng Tên', party: 1, sex: 0, head: 10,
      body: 158, level: 1, scene: 20001, x: 85, y: 92, copper: 10000,
      wallet: { gold: 50, locked: 0 },
      combat: { hp: 1000, mp: 500, pp: 100, buffs: {}, cooldowns: {}, castUntil: 0 },
      inventory: { pages: 1, cooldown: 0, originalCatalogVersion: 1, slots: [] },
    }] }));
    child = spawn(process.execPath, ['-e', `
      const app = require('./server/src/app.cjs');
      app.server.once('listening', () => process.send({ port: app.server.address().port }));
      app.server.once('close', () => { if (process.connected) process.disconnect(); });
      process.on('message', message => { if (message.stop) app.shutdown(); });
    `], { cwd: root, env: { ...process.env, HOST: '127.0.0.1', PORT: '0', STATE_FILE: stateFile,
      MYSQL_URL: '', REDIS_URL: '', TRAINING_DUMMY: '', ADMIN_SHUTDOWN_TOKEN: '', SAVE_INTERVAL_MS: '60000' },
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
    const login = await post('/api/login', { account: 'role-create-owner' });
    const token = login.body.token;
    assert.ok(token);

    const created = async body => post('/api/role/create', { token, ...body });

    assert.equal((await created({ name: '   ', party: 1, head: 10 })).status, 400, 'blank name');
    assert.equal((await created({ party: 1, head: 10 })).status, 400, 'missing name');
    assert.equal((await created({ name: 'Trùng Tên', party: 1, head: 10 })).status, 409, 'duplicate name');
    assert.equal((await created({ name: 'Tên Khác', party: 99, head: 10 })).status, 400, 'unknown party');
    assert.equal((await created({ name: 'Tên Khác', party: 0, head: 10 })).status, 400, 'party zero');
    assert.equal((await created({ name: 'Tên Khác', party: 1, head: 99 })).status, 400, 'unknown head');

    const valid = await created({ name: '  Hiệp Khách  ', party: 3, head: 12 });
    assert.equal(valid.status, 200);
    assert.equal(valid.body.role.name, 'Hiệp Khách', 'the name is trimmed before saving');
    assert.equal(valid.body.role.party, 3);
    assert.equal(valid.body.role.head, 12);

    // Defaults still work for clients that omit party/head.
    const defaults = await created({ name: 'Mặc Định' });
    assert.equal(defaults.status, 200);
    assert.equal(defaults.body.role.party, 1);
    assert.equal(defaults.body.role.head, 10);
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit'), deadline = setTimeout(() => child.kill('SIGKILL'), 5000);
      try { if (child.connected) child.send({ stop: true }); else child.kill('SIGKILL'); await exited; }
      finally { clearTimeout(deadline); }
    }
    await fs.rm(directory, { recursive: true, force: true });
  }
});
