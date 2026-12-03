'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const syncFs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const acorn = require('acorn');
const { WebSocket } = require('ws');
const { Writer, frames } = require('../src/network/codec.cjs');

const root = path.resolve(__dirname, '../..');
function frame(id, build) {
  const writer = new Writer(); build?.(writer);
  const body = writer.bytes(), raw = Buffer.alloc(body.length + 6);
  raw.writeUInt16BE(raw.length); raw.writeInt32BE(id, 2); body.copy(raw, 6);
  return raw;
}
async function waitFor(predicate, label, timeout = 10000) {
  const deadline = Date.now() + timeout;
  while (!await predicate()) {
    if (Date.now() >= deadline) assert.fail('Timed out: ' + label);
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

class Reader {
  constructor(body) { this.body = body; this.offset = 0; this.bad = false; }
  get left() { return this.body.length - this.offset; }
  number(method, size) {
    assert.ok(this.left >= size, 'complete achievement response field');
    const value = this.body[method](this.offset); this.offset += size; return value;
  }
  u8() { return this.number('readUInt8', 1); }
  u16() { return this.number('readUInt16BE', 2); }
  u32() { return this.number('readUInt32BE', 4); }
  i32() { return this.number('readInt32BE', 4); }
  f64() { return this.number('readDoubleBE', 8); }
  str() {
    const length = this.u16(); assert.ok(this.left >= length, 'complete UTF-8 field');
    const text = this.body.toString('utf8', this.offset, this.offset + length);
    this.offset += length; return text;
  }
}
let parsers;
function shippedParsers() {
  if (parsers) return parsers;
  const filename = path.join(root, 'client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-OZKQYQFC.js');
  const source = syncFs.readFileSync(filename, 'utf8');
  const ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'module' });
  const functions = ['b', 'c', 'Ct', 'yt', 'kt', 'Dt'].map(name => {
    const node = ast.body.find(n => n.type === 'FunctionDeclaration' && n.id.name === name);
    assert.ok(node, 'shipped achievement parser/decoder ' + name);
    return source.slice(node.start, node.end);
  }).join('\n');
  const variables = ast.body.filter(n => n.type === 'VariableDeclaration').flatMap(n => n.declarations);
  const flags = ['At', 'Ft', 'Gt'].map(name => {
    const node = variables.find(n => n.id.name === name);
    assert.ok(node, 'shipped achievement flag ' + name);
    return 'const ' + name + '=' + source.slice(node.init.start, node.init.end) + ';';
  }).join('\n');
  parsers = vm.runInNewContext(functions + '\n' + flags + '\n({info:Ct,done:yt,claim:kt,heads:Dt})');
  return parsers;
}
function parse(kind, event) {
  assert.ok(event, 'server sent ' + kind);
  const reader = new Reader(event.body), result = shippedParsers()[kind](reader);
  assert.equal(reader.left, 0, 'unchanged client parser consumes entire ' + kind + ' packet');
  assert.equal(reader.bad, false); return result;
}
function assets(role) {
  return { inventory: role.inventory, wallet: role.wallet, copper: role.copper,
    points: role.achievements.points, claimed: role.achievements.claimed, hp: role.combat.hp };
}

test('achievement real app: one popup across maps/reconnect, equip-only C572 and atomic one-time C573', { timeout: 30000 }, async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mct-achievement-network-'));
  const stateFile = path.join(directory, 'state.json');
  const fixture = { id: 100001, account: 'achievement-network', name: 'AchievementWire',
    party: 1, head: 10, sex: 0, body: 158, level: 30, onlineMinutes: 120,
    scene: 20001, x: 85, y: 92, exp: 0, copper: 10000,
    wallet: { gold: 50, locked: 0 },
    combat: { hp: 1000, mp: 500, pp: 100, buffs: {}, cooldowns: {}, castUntil: 0 },
    inventory: { pages: 1, originalCatalogVersion: 1, cooldown: 0, slots: [] },
    achievements: { points: 0, done: {}, claimed: {}, progress: {} } };
  const sockets = [], faults = [];
  let child, port, shutdown, diagnostics = '', serial = 0;
  try {
    await fs.writeFile(stateFile, JSON.stringify({ next: 100002, roles: [fixture] }));
    const script = `
      const app=require('./server/src/app.cjs');
      app.server.once('listening',()=>process.send({port:app.server.address().port}));
      app.server.once('close',()=>{if(process.connected)process.disconnect();});
      process.on('message',message=>{if(message.shutdown)app.shutdown();});
    `;
    child = spawn(process.execPath, ['-e', script], { cwd: root,
      env: { ...process.env, HOST: '127.0.0.1', PORT: '0', STATE_FILE: stateFile,
        MYSQL_URL: '', REDIS_URL: '', TRAINING_DUMMY: '', SAVE_INTERVAL_MS: '60000', ADMIN_SHUTDOWN_TOKEN: '' },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    child.stdout.on('data', data => { diagnostics = (diagnostics + data).slice(-4000); });
    child.stderr.on('data', data => { diagnostics = (diagnostics + data).slice(-4000); });
    child.on('message', message => { if (message.port) port = message.port; });
    await waitFor(() => port || (child.exitCode !== null && assert.fail(diagnostics)), 'app startup');
    const api = async (route, body) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/${route}`, { method: 'POST',
        signal: AbortSignal.timeout(5000), headers: { 'content-type': 'application/json', connection: 'close' },
        body: JSON.stringify(body) });
      assert.equal(response.status, 200, route); return response.json();
    };
    const current = async client => (await api('role/list', { token: client.token })).roles.find(r => r.id === fixture.id);
    const ready = client => waitFor(() => client.sceneVersion > 0 && client.readyVersion === client.sceneVersion, 'scene readiness');
    const connect = async () => {
      const { token } = await api('login', { account: fixture.account });
      const client = { token, events: [], sceneVersion: 0, readyVersion: 0,
        socket: new WebSocket(`ws://127.0.0.1:${port}/ws`) };
      sockets.push(client);
      client.socket.on('error', error => faults.push(error));
      client.socket.on('message', raw => {
        try {
          assert.equal(raw.readUInt16BE(), raw.length, 'complete frame length');
          for (const packet of frames(raw)) {
            client.events.push({ id: packet.id, body: Buffer.from(packet.body) });
            if (packet.id === 102) {
              client.scene = packet.body.readInt32BE(); client.sceneVersion++;
              client.socket.send(frame(2, w => w.i32(client.scene)));
            }
            if (packet.id === 1190) client.readyVersion = client.sceneVersion;
          }
        } catch (error) { faults.push(error); }
      });
      await once(client.socket, 'open');
      client.socket.send(frame(1, w => w.u16(3).str(token).i32(fixture.id)));
      await ready(client);
      if (faults.length) throw faults[0];
      return client;
    };
    const sync = async (client, ...commands) => {
      const start = client.events.length, marker = 'achievement-barrier-' + ++serial;
      client.socket.send(Buffer.concat([...commands, frame(4, w => w.u8(0).str(marker))]));
      await waitFor(() => {
        if (faults.length) throw faults[0];
        return client.events.slice(start).some(p => p.id === 108 && p.body.includes(marker));
      }, 'ordered packet barrier');
      assert.equal(client.socket.readyState, WebSocket.OPEN);
      return client.events.slice(start);
    };

    const client = await connect();
    await sync(client);
    const notifications = client.events.filter(p => p.id === 582);
    assert.equal(notifications.length, 1, 'the initial achievement backlog is one toast');
    const done = parse('done', notifications[0]);
    assert.equal(done.id, 1031); assert.equal(done.pending, true); assert.equal(done.points, 0);
    const before = await current(client), baseline = assets(before);
    assert.equal(before.achievements.notified[1031], true);

    const used = await sync(client, frame(572, w => w.i32(1031)));
    const equipped = await current(client);
    assert.equal(equipped.achieveTitle, 1031);
    assert.equal(equipped.achieveTitleText, 'Bất Khả Chiến Bại');
    assert.deepEqual(assets(equipped), baseline, 'Use only equips and does not claim or grant items');
    assert.equal(used.some(p => p.id === 583), false);
    assert.equal(parse('info', used.find(p => p.id === 581)).title, 1031);
    const heads = parse('heads', used.find(p => p.id === 587));
    assert.equal(heads.find(row => row.id === fixture.id).achieve, 1031);

    const mapStart = client.events.length, previousVersion = client.sceneVersion;
    await sync(client, frame(2041, w => w.i32(20002)));
    await waitFor(() => client.sceneVersion > previousVersion && client.readyVersion === client.sceneVersion, 'world travel SceneReady');
    await sync(client);
    assert.equal(client.scene, 20002);
    assert.equal(client.events.slice(mapStart).some(p => p.id === 582), false, 'a map change must not reopen stale achievement popups');
    const beforeClaim = await current(client);

    const claimed = await sync(client, frame(573, w => w.i32(1031)));
    const result = parse('claim', claimed.find(p => p.id === 583));
    assert.equal(result.id, 1031); assert.equal(result.ok, true);
    const rewarded = await current(client);
    assert.ok(rewarded.achievements.claimed[1031]);
    assert.equal(rewarded.achievements.points, beforeClaim.achievements.points + 3);
    assert.equal(rewarded.wallet.locked, beforeClaim.wallet.locked + 3);
    assert.equal(rewarded.combat.hp, beforeClaim.combat.hp + 3);
    assert.equal(rewarded.inventory.slots.filter(item => item.id === 1001).reduce((n, item) => n + item.count, 0), 1);
    const info = parse('info', claimed.find(p => p.id === 581));
    assert.equal(info.done.get(1031), false, 'the real client sees reward no longer pending');
    assert.equal(info.points, 3);

    const duplicate = await sync(client, frame(573, w => w.i32(1031)));
    assert.equal(parse('claim', duplicate.find(p => p.id === 583)).ok, false);
    assert.deepEqual(assets(await current(client)), assets(rewarded), 'replay cannot duplicate any reward');
    client.socket.close(); await once(client.socket, 'close');
    const reconnected = await connect(); await sync(reconnected);
    assert.equal(reconnected.events.some(p => p.id === 582), false, 'persisted notification markers survive a new socket');
    const afterReconnect = await current(reconnected);
    assert.deepEqual(assets(afterReconnect), assets(rewarded));
    assert.equal(afterReconnect.achieveTitle, 1031);

    for (const item of sockets) item.socket.terminate();
    shutdown = once(child, 'exit'); child.send({ shutdown: true }); await shutdown;
    assert.equal(child.exitCode, 0, diagnostics);
    const persisted = JSON.parse(await fs.readFile(stateFile, 'utf8')).roles[0];
    assert.ok(persisted.achievements.claimed[1031]); assert.equal(persisted.achievements.notified[1031], true);
    assert.deepEqual(assets(persisted), assets(rewarded));
    assert.deepEqual(faults, []);
  } finally {
    for (const item of sockets) item.socket.terminate();
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = shutdown || once(child, 'exit');
      if (child.connected) child.send({ shutdown: true });
      const fallback = setTimeout(() => child.kill('SIGKILL'), 6000);
      try { await exited; } finally { clearTimeout(fallback); }
    }
    const resolved = path.resolve(directory);
    assert.equal(path.dirname(resolved), path.resolve(os.tmpdir()));
    assert.ok(path.basename(resolved).startsWith('mct-achievement-network-'));
    await fs.rm(resolved, { recursive: true, force: true });
  }
});
