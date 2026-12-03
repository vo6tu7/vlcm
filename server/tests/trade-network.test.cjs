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
const bytes = write => { const writer = new Writer(); write?.(writer); return writer.bytes(); };
const EMPTY = { tradeId: '', revision: 0, lockToken: '' };
function frame(id, body = Buffer.alloc(0)) {
  const raw = Buffer.alloc(body.length + 6);
  raw.writeUInt16BE(raw.length); raw.writeInt32BE(id, 2); body.copy(raw, 6); return raw;
}
function command(action, write, meta = EMPTY) {
  return frame(870, bytes(w => {
    w.u8(action); write?.(w);
    w.u8(1).str(meta.tradeId).u32(meta.revision).str(meta.lockToken);
  }));
}
function metadata(packet) {
  assert.ok(packet && packet.body.length >= 78, 'trade response includes a full v1 tail');
  const body = packet.body, offset = body.length - 78;
  assert.equal(body[offset], 1); assert.equal(body.readUInt16BE(offset + 1), 36);
  assert.equal(body.readUInt16BE(offset + 43), 32);
  return { tradeId: body.toString('utf8', offset + 3, offset + 39),
    revision: body.readUInt32BE(offset + 39), lockToken: body.toString('utf8', offset + 45, offset + 77),
    state: body[offset + 77] };
}
async function waitFor(predicate, label, timeout = 6000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw Error('Timed out: ' + label);
}
const assets = role => ({ copper: role.copper, inventory: role.inventory, wallet: role.wallet,
  tradeReceipts: role.tradeReceipts || {} });

async function withServer(run, { gatePersistence = false } = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mct-trade-network-'));
  const stateFile = path.join(directory, 'state.json');
  const fixture = (id, name, slots, copper) => ({
    id, name, account: 'trade-network-' + id, party: 1, head: 10, sex: 0, body: 158,
    level: 30, scene: 20001, x: 85 + id % 2, y: 92, copper, wallet: { gold: 50, locked: 0 },
    combat: { hp: 1000, mp: 500, pp: 100, buffs: {}, cooldowns: {}, castUntil: 0 },
    inventory: { pages: 1, originalCatalogVersion: 1, cooldown: 0, slots },
  });
  const roles = [fixture(100001, 'TradeSeller', [{ slot: 100, id: 30101, count: 2, bind: false }], 0),
    fixture(100002, 'TradeBuyer', [], 100)];
  const clients = [], failures = [], ipc = [];
  let child, port, serial = 0, diagnostics = '';
  try {
    await fs.writeFile(stateFile, JSON.stringify({ next: 100003, roles }));
    const script = `
      const { Checkpoint } = require('./server/src/persistence/checkpoint.cjs');
      const originalFlush = Checkpoint.prototype.flush;
      let gated = ${gatePersistence}, waiting = [];
      Checkpoint.prototype.flush = async function () {
        if (gated && this.snapshot().roles.some(role => Object.keys(role.tradeReceipts || {}).length)) {
          process.send({ pending: true });
          await new Promise(resolve => waiting.push(resolve));
        }
        return originalFlush.call(this);
      };
      const app = require('./server/src/app.cjs');
      app.server.once('listening', () => process.send({ port: app.server.address().port }));
      app.server.once('close', () => { if (process.connected) process.disconnect(); });
      process.on('message', message => {
        if (message.release) { gated = false; for (const resolve of waiting.splice(0)) resolve(); }
        if (message.shutdown) app.shutdown();
      });
    `;
    child = spawn(process.execPath, ['-e', script], { cwd: root,
      env: { ...process.env, HOST: '127.0.0.1', PORT: '0', STATE_FILE: stateFile,
        MYSQL_URL: '', REDIS_URL: '', TRAINING_DUMMY: '', SAVE_INTERVAL_MS: '60000', ADMIN_SHUTDOWN_TOKEN: '' },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    child.stdout.on('data', data => { diagnostics = (diagnostics + data).slice(-3000); });
    child.stderr.on('data', data => { diagnostics = (diagnostics + data).slice(-3000); });
    child.on('message', message => { ipc.push(message); if (message.port) port = message.port; });
    await waitFor(() => port || (child.exitCode !== null && assert.fail(diagnostics)), 'server startup', 12000);
    const api = async (route, body) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/${route}`, {
        method: 'POST', signal: AbortSignal.timeout(5000),
        headers: { 'content-type': 'application/json', connection: 'close' }, body: JSON.stringify(body),
      });
      assert.equal(response.status, 200, route); return response.json();
    };
    const current = async client => (await api('role/list', { token: client.token })).roles.find(role => role.id === client.role.id);
    async function connect(role, { rejected = false } = {}) {
      const { token } = await api('login', { account: role.account });
      const client = { role, token, events: [], socket: new WebSocket(`ws://127.0.0.1:${port}/ws`) };
      clients.push(client);
      client.socket.on('error', error => failures.push(error));
      client.socket.on('message', raw => {
        try {
          assert.equal(raw.readUInt16BE(), raw.length, 'outgoing u16 totalLength matches frame size');
          const packets = frames(raw); assert.equal(packets.length, 1);
          for (const packet of packets) {
            const event = { id: packet.id, body: Buffer.from(packet.body), raw: Buffer.from(raw) };
            if (packet.id === 877 && packet.body[0] === 1) {
              event.durable = fs.readFile(stateFile, 'utf8').then(JSON.parse);
            }
            client.events.push(event);
          }
        } catch (error) { failures.push(error); }
      });
      await once(client.socket, 'open');
      const closed = rejected ? once(client.socket, 'close') : null;
      client.socket.send(frame(1, bytes(w => w.u16(3).str(token).i32(role.id))));
      if (rejected) { assert.equal((await closed)[0], 1008); return client; }
      await waitFor(() => client.events.some(event => event.id === 102), 'scene entry');
      client.socket.send(frame(2, bytes(w => w.i32(role.scene))));
      await waitFor(() => client.events.some(event => event.id === 1190), 'ready features');
      client.ready = true;
      return client;
    }
    async function sync(client, ...packets) {
      const marker = 'trade-network-barrier-' + ++serial;
      const active = clients.filter(peer => peer.ready && peer.socket.readyState === WebSocket.OPEN);
      const before = new Map(active.map(peer => [peer, peer.events.length]));
      client.socket.send(Buffer.concat([...packets, frame(4, bytes(w => w.u8(0).str(marker)))]));
      await waitFor(() => {
        if (failures.length) throw failures[0];
        return active.every(peer => peer.events.slice(before.get(peer)).some(event => event.id === 108 && event.body.includes(marker)));
      }, 'ordered chat barrier');
      assert.equal(client.socket.readyState, WebSocket.OPEN);
      return client.events.slice(before.get(client));
    }
    const meta = client => metadata(client.events.findLast(event => event.id >= 871 && event.id <= 877));
    const call = (client, action, write, tail = meta(client)) => sync(client, command(action, write, tail));
    const a = await connect(roles[0]), b = await connect(roles[1]);
    async function open() {
      await call(a, 1, w => w.i32(b.role.id), EMPTY);
      assert.equal(a.events.findLast(event => event.id === 871).body.readInt32BE(), a.role.id);
      assert.equal(b.events.findLast(event => event.id === 871).body.readInt32BE(), a.role.id);
      await call(b, 2, w => w.u8(1).i32(a.role.id));
      assert.equal(meta(a).state, 2); assert.equal(meta(b).state, 2);
    }
    async function prepare() {
      await open();
      await call(a, 4, w => w.i16(100).i16(1));
      await call(b, 6, w => w.u8(1).f64(100));
      await call(a, 9); await call(b, 9);
      assert.equal(meta(a).state, 3); assert.equal(meta(b).state, 3);
    }
    await run({ a, b, call, sync, meta, open, prepare, current, ipc, child, connect,
      readState: async () => JSON.parse(await fs.readFile(stateFile, 'utf8')) });
    assert.deepEqual(failures, [], diagnostics);
  } finally {
    if (child?.connected) child.send({ release: true });
    for (const client of clients) client.socket.terminate();
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      if (child.connected) child.send({ shutdown: true });
      const fallback = setTimeout(() => child.kill('SIGKILL'), 6000);
      try { await exited; } finally { clearTimeout(fallback); }
    }
    await fs.rm(directory, { recursive: true, force: true });
  }
}

test('C870 real app: durable swap, one-confirm wait, replay safety, inventory guard and disconnect cleanup', { timeout: 25000 }, async () => {
  await withServer(async h => {
    const initial = [assets(await h.current(h.a)), assets(await h.current(h.b))];
    await h.prepare();
    const blocked = await h.sync(h.a, frame(262, bytes(w => w.i16(100))));
    assert.ok(blocked.some(event => event.id === 112 && event.body.toString('utf8').includes('khóa')));
    await h.call(h.a, 10);
    assert.equal(h.meta(h.a).state, 4);
    assert.deepEqual([assets(await h.current(h.a)), assets(await h.current(h.b))], initial, 'one confirm never transfers assets');
    assert.equal(h.a.events.filter(event => event.id === 877 && event.body[0] === 1).length, 0);
    const confirm = command(10, null, h.meta(h.b));
    await h.sync(h.b, confirm);
    const resultA = h.a.events.findLast(event => event.id === 877), resultB = h.b.events.findLast(event => event.id === 877);
    assert.equal(resultA.body[0], 1); assert.equal(resultB.body[0], 1);
    const tradeId = metadata(resultA).tradeId;
    const durable = await resultA.durable, [savedA, savedB] = durable.roles;
    assert.equal(savedA.copper, 100); assert.equal(savedB.copper, 0);
    assert.deepEqual(savedA.inventory.slots, [{ slot: 100, id: 30101, count: 1, bind: false }]);
    assert.deepEqual(savedB.inventory.slots, [{ slot: 100, id: 30101, count: 1, bind: false }]);
    assert.deepEqual(savedA.tradeReceipts[tradeId], savedB.tradeReceipts[tradeId], 'both roles and receipt are durable when success is received');
    assert.equal(savedA.tradeReceipts[tradeId].success, true);
    const completed = [assets(await h.current(h.a)), assets(await h.current(h.b))];
    await h.sync(h.b, confirm);
    assert.deepEqual([assets(await h.current(h.a)), assets(await h.current(h.b))], completed, 'replayed Confirm does not swap again');
    await h.open();
    await h.call(h.a, 4, w => w.i16(100).i16(1));
    const start = h.b.events.length;
    h.a.socket.close(); await once(h.a.socket, 'close');
    await waitFor(() => h.b.events.slice(start).some(event => event.id === 877 && event.body[0] === 0), 'disconnect cancellation');
    assert.equal(h.meta(h.b).state, 7);
    assert.deepEqual([assets(await h.current(h.a)), assets(await h.current(h.b))], completed, 'disconnect does not refund or consume reserved items');
  });
});

test('C870 real app rejects reconnect while a disconnected participant has a pending durable commit', { timeout: 25000 }, async () => {
  await withServer(async h => {
    await h.prepare(); await h.call(h.a, 10);
    h.b.socket.send(command(10, null, h.meta(h.b)));
    await waitFor(() => h.ipc.some(message => message.pending), 'final persistence gate');
    const original = await h.readState();
    assert.equal(original.roles[0].copper, 0, 'precommit checkpoint retains original assets while final write is gated');
    h.a.socket.close(); await once(h.a.socket, 'close');
    await waitFor(() => h.ipc.filter(message => message.pending).length >= 2, 'disconnect cleanup reached checkpoint after owner removal');
    await h.connect(h.a.role, { rejected: true });
    h.child.send({ release: true });
    await waitFor(() => h.b.events.some(event => event.id === 877 && event.body[0] === 1), 'pending commit completes after persistence release');
    const receipt = h.b.events.findLast(event => event.id === 877);
    const saved = await receipt.durable;
    assert.equal(saved.roles[0].copper, 100); assert.equal(saved.roles[1].copper, 0);
    assert.deepEqual(saved.roles[0].tradeReceipts, saved.roles[1].tradeReceipts);
  }, { gatePersistence: true });
});
