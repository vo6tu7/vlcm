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
function frame(id, body = Buffer.alloc(0)) {
  const raw = Buffer.alloc(body.length + 6);
  raw.writeUInt16BE(raw.length); raw.writeInt32BE(id, 2); body.copy(raw, 6); return raw;
}
async function waitFor(predicate, label, timeout = 6000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw Error('Timed out: ' + label);
}
class Reader {
  constructor(body) { this.body = body; this.offset = 0; }
  get left() { return this.body.length - this.offset; }
  number(method, size) {
    assert.ok(this.left >= size, 'response includes required field');
    const value = this.body[method](this.offset); this.offset += size; return value;
  }
  u8() { return this.number('readUInt8', 1); }
  u16() { return this.number('readUInt16BE', 2); }
  i32() { return this.number('readInt32BE', 4); }
  u32() { return this.number('readUInt32BE', 4); }
  str() {
    const length = this.u16(); assert.ok(this.left >= length);
    const value = this.body.toString('utf8', this.offset, this.offset + length); this.offset += length; return value;
  }
}
function list(event) {
  const reader = new Reader(event.body), result = { npc: reader.i32(), rows: [] };
  for (let count = reader.u8(); count > 0; count--) {
    const row = { id: reader.i32(), scene: reader.i32(), name: reader.str(), icon: reader.str(), color: reader.u32(),
      level: reader.u16(), rank: reader.u16(), solo: reader.u8(), mode: reader.u8(),
      entered: reader.u16(), limit: reader.u16(), extra: reader.u8(), flags: reader.u8(),
      note: reader.str(), description: reader.str(), items: [] };
    for (let items = reader.u8(); items > 0; items--) row.items.push({ id: reader.i32(), count: reader.i32(), name: reader.str() });
    result.rows.push(row);
  }
  assert.equal(reader.left, 0, 'S670 matches the complete legacy client layout'); return result;
}
function invitation(event) {
  const reader = new Reader(event.body), result = { id: reader.i32(), name: reader.str(), level: reader.u16(),
    mode: reader.u8(), seconds: reader.u8(), leader: reader.i32(), head: reader.u8(), portrait: reader.str(),
    limit: reader.u16(), members: [] };
  for (let count = reader.u8(); count > 0; count--) result.members.push({ id: reader.i32(), name: reader.str(),
    level: reader.u16(), party: reader.u8(), status: reader.u8() });
  assert.equal(reader.left, 0, 'S671 matches the complete legacy client layout'); return result;
}
const position = role => ({ scene: role.scene, x: role.x, y: role.y });
const assets = role => ({ inventory: role.inventory, copper: role.copper, exp: role.exp || 0, wallet: role.wallet });
const enter = frame(651, bytes(w => w.i32(1656).i32(20198).u8(1).u8(0)));
const portal = bytes(w => w.i16(9).i16(40));

async function withServer(run, { level = 30, stale = false } = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mct-instance-network-'));
  const stateFile = path.join(directory, 'state.json'), ipc = [], clients = [], failures = [];
  const fixture = (id, name) => ({ id, name, account: 'instance-network-' + id, party: 1, head: 10,
    sex: 0, body: 158, level, scene: 20002, x: 59, y: 67, exp: 0, copper: 100,
    wallet: { gold: 50, locked: 0 },
    inventory: { pages: 1, originalCatalogVersion: 1, cooldown: 0, slots: [] },
    combat: { hp: 1000, mp: 500, pp: 100, buffs: {}, cooldowns: {}, castUntil: 0 } });
  const roles = [fixture(100001, 'InstanceLeader'), fixture(100002, 'InstanceMember')];
  if (stale) {
    Object.assign(roles[0], { scene: 20198, x: 9, y: 40,
      instances: { date: new Date().toISOString().slice(0, 10), counts: { 1: 1 } },
      activeInstance: { id: 1, startedAt: Date.now(), returnTo: { scene: 20002, x: 59, y: 67 } } });
  }
  let child, port, serial = 0, diagnostics = '';
  try {
    await fs.writeFile(stateFile, JSON.stringify({ next: 100003, roles }));
    const script = `
      const worldModule = require('./server/src/world/world.cjs'), BaseWorld = worldModule.World;
      let world;
      worldModule.World = class extends BaseWorld { constructor(options) { super(options); world = this; } };
      const app = require('./server/src/app.cjs');
      app.server.once('listening', () => process.send({ port: app.server.address().port }));
      app.server.once('close', () => { if (process.connected) process.disconnect(); });
      process.on('message', message => {
        if (message.position) {
          const peer = [...app.wss.clients].find(ws => ws.role?.id === message.id);
          if (peer?.entity) {
            peer.role.x = message.position.x; peer.role.y = message.position.y;
            world.move(peer.entity, peer.role.x, peer.role.y);
            process.send({ positioned: message.id });
          }
        }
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
        method: 'POST', signal: AbortSignal.timeout(5000), headers: { 'content-type': 'application/json', connection: 'close' },
        body: JSON.stringify(body),
      });
      assert.equal(response.status, 200, route); return response.json();
    };
    const current = async client => (await api('role/list', { token: client.token })).roles.find(role => role.id === client.role.id);
    const ready = client => waitFor(() => client.sceneVersion > 0 && client.readyVersion === client.sceneVersion, 'C2 scene readiness');
    async function connect(role) {
      const { token } = await api('login', { account: role.account });
      const client = { role, token, events: [], sceneVersion: 0, readyVersion: 0,
        socket: new WebSocket(`ws://127.0.0.1:${port}/ws`) };
      clients.push(client);
      client.socket.on('error', error => failures.push(error));
      client.socket.on('message', raw => {
        try {
          assert.equal(raw.readUInt16BE(), raw.length, 'u16 totalLength matches complete server frame');
          const packets = frames(raw); assert.equal(packets.length, 1);
          for (const packet of packets) {
            const event = { id: packet.id, body: Buffer.from(packet.body), raw: Buffer.from(raw) };
            client.events.push(event);
            if (event.id === 102) {
              assert.equal(event.body.length, 9);
              client.sceneVersion++;
              client.scene = event.body.readInt32BE();
              client.socket.send(frame(2, bytes(w => w.i32(client.scene))));
            }
            if (event.id === 1190) client.readyVersion = client.sceneVersion;
          }
        } catch (error) { failures.push(error); }
      });
      await once(client.socket, 'open');
      client.socket.send(frame(1, bytes(w => w.u16(3).str(token).i32(role.id))));
      await ready(client);
      return client;
    }
    async function sync(client, ...packets) {
      const marker = 'instance-network-barrier-' + ++serial, start = client.events.length;
      client.socket.send(Buffer.concat([...packets, frame(4, bytes(w => w.u8(0).str(marker)))]));
      await waitFor(() => {
        if (failures.length) throw failures[0];
        return client.events.slice(start).some(event => event.id === 108 && event.body.includes(marker));
      }, 'ordered chat barrier');
      assert.equal(client.socket.readyState, WebSocket.OPEN);
      return client.events.slice(start);
    }
    async function moveToPortal(client) {
      const start = ipc.length;
      child.send({ id: client.role.id, position: { x: 9, y: 40 } });
      await waitFor(() => ipc.slice(start).some(message => message.positioned === client.role.id), 'test positioning uses real world movement');
    }
    const a = await connect(roles[0]);
    await run({ a, roles, connect, sync, current, ready, moveToPortal,
      readState: async () => JSON.parse(await fs.readFile(stateFile, 'utf8')) });
    assert.deepEqual(failures, [], diagnostics);
  } finally {
    for (const client of clients) client.socket.terminate();
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      if (child.connected) child.send({ shutdown: true });
      const fallback = setTimeout(() => child.kill('SIGKILL'), 6000);
      try { await exited; } finally { clearTimeout(fallback); }
    }
    assert.ok(path.resolve(directory).startsWith(path.resolve(os.tmpdir()) + path.sep));
    await fs.rm(directory, { recursive: true, force: true });
  }
}

test('instance real app C650/C651: list, solo entry, confirmed portal return and disconnect persistence', { timeout: 30000 }, async () => {
  await withServer(async h => {
    const origin = position(await h.current(h.a)), before = assets(await h.current(h.a));
    const listing = await h.sync(h.a, frame(650, bytes(w => w.i32(1656))));
    const rows = list(listing.find(event => event.id === 670));
    assert.equal(rows.npc, 1656); assert.equal(rows.rows.length, 5);
    assert.deepEqual(rows.rows.map(row => [row.id, row.scene]), [[1, 20198], [2, 20201], [3, 20202], [6, 20177], [13, 20208]]);
    assert.equal(rows.rows[0].entered, 0); assert.equal(rows.rows[0].limit, 3);
    assert.equal(rows.rows[0].items[0].id, 2010);
    await h.sync(h.a, enter); await h.ready(h.a);
    let role = await h.current(h.a);
    assert.equal(role.scene, 20198); assert.equal(role.activeInstance.id, 1);
    assert.deepEqual(role.activeInstance.returnTo, origin); assert.equal(role.instances.counts[1], 1);
    assert.ok(h.a.events.some(event => event.id === 675 && event.body.readInt32BE() === 1));
    assert.ok(h.a.events.some(event => event.id === 678 && event.body.readInt32BE() === 20198));
    const duplicate = await h.sync(h.a, enter);
    assert.ok(duplicate.some(event => event.id === 674));
    assert.equal((await h.current(h.a)).instances.counts[1], 1, 'repeated enter does not consume another daily visit');
    await h.moveToPortal(h.a);
    assert.ok((await h.sync(h.a, frame(655, portal))).some(event => event.id === 674), 'unsolicited portal confirmation rejected');
    const prompt = await h.sync(h.a, frame(10051, portal));
    assert.ok(prompt.some(event => event.id === 679), 'normal map portal routes through instance confirmation');
    assert.equal((await h.current(h.a)).scene, 20198);
    await h.sync(h.a, frame(655, portal)); await h.ready(h.a);
    role = await h.current(h.a);
    assert.deepEqual(position(role), origin); assert.equal(role.activeInstance, undefined);
    assert.deepEqual(assets(role), before, 'leaving grants no completion reward');
    await h.sync(h.a, enter); await h.ready(h.a);
    h.a.socket.close(); await once(h.a.socket, 'close');
    await waitFor(async () => {
      const saved = (await h.readState()).roles[0];
      return saved.scene === origin.scene && saved.x === origin.x && saved.y === origin.y && !saved.activeInstance;
    }, 'disconnect restoration persisted in the real checkpoint');
    const reconnect = await h.connect(h.roles[0]), restored = await h.current(reconnect);
    assert.deepEqual(position(restored), origin); assert.equal(restored.activeInstance, undefined);
    assert.equal(restored.instances.counts[1], 2); assert.deepEqual(assets(restored), before);
  });
});

test('instance real app rejects low-level entry and malformed or unsupported requests without mutation', { timeout: 25000 }, async () => {
  await withServer(async h => {
    const before = await h.current(h.a);
    const result = await h.sync(h.a, enter, frame(651, Buffer.alloc(9)), frame(653), frame(656), frame(658));
    assert.ok(result.filter(event => event.id === 674).length >= 2);
    const after = await h.current(h.a);
    assert.equal(after.activeInstance, undefined); assert.equal(after.instances.counts[1] || 0, 0);
    assert.deepEqual(position(after), position(before)); assert.deepEqual(assets(after), assets(before));
  }, { level: 10 });
});

test('instance real app C652: team invitation decline, stale reply rejection and coordinated entry', { timeout: 30000 }, async () => {
  await withServer(async h => {
    const b = await h.connect(h.roles[1]);
    await h.sync(h.a, frame(420), frame(421, bytes(w => w.u8(0).i32(b.role.id))));
    await waitFor(() => b.events.some(event => event.id === 437), 'real team invitation');
    await h.sync(b, frame(422, bytes(w => w.u8(1).i32(h.a.role.id))));
    assert.ok((await h.sync(b, enter)).some(event => event.id === 674), 'only the team leader may open an instance');
    await h.sync(h.a, enter);
    await waitFor(() => b.events.some(event => event.id === 671), 'instance invitation broadcast');
    let invite = invitation(b.events.findLast(event => event.id === 671));
    assert.equal(invite.members.length, 2); assert.equal(invite.leader, h.a.role.id);
    assert.deepEqual(invite.members.map(member => member.status), [1, 3]);
    assert.equal((await h.current(h.a)).activeInstance, undefined);
    assert.equal((await h.current(b)).activeInstance, undefined);
    await h.sync(b, frame(652, bytes(w => w.i32(invite.id).u8(2))));
    assert.equal((await h.current(h.a)).instances.counts[1] || 0, 0);
    assert.ok((await h.sync(b, frame(652, bytes(w => w.i32(invite.id).u8(1))))).some(event => event.id === 674), 'a stale accepted reply cannot restart a declined invitation');
    assert.ok((await h.sync(b, frame(652, bytes(w => w.i32(0).u8(1))))).some(event => event.id === 674), 'unsolicited replies are rejected');
    const start = b.events.length;
    await h.sync(h.a, enter);
    await waitFor(() => b.events.slice(start).some(event => event.id === 671), 'second invitation');
    invite = invitation(b.events.findLast(event => event.id === 671));
    await h.sync(b, frame(652, bytes(w => w.i32(invite.id).u8(1))));
    await h.ready(h.a); await h.ready(b);
    for (const client of [h.a, b]) {
      const role = await h.current(client);
      assert.equal(role.scene, 20198); assert.equal(role.activeInstance.id, 1);
      assert.deepEqual(role.activeInstance.returnTo, { scene: 20002, x: 59, y: 67 });
      assert.equal(role.instances.counts[1], 1);
      assert.ok(client.events.some(event => event.id === 672 && event.body.readInt32BE() === b.role.id && event.body[4] === 1));
    }
    assert.ok((await h.sync(b, frame(652, bytes(w => w.i32(invite.id).u8(1))))).some(event => event.id === 674));
    assert.equal((await h.current(b)).instances.counts[1], 1, 'accepted reply replay cannot enter twice');
  });
});

test('instance real app login recovers a persisted stale run before sending S102', { timeout: 25000 }, async () => {
  await withServer(async h => {
    const scene = h.a.events.find(event => event.id === 102), role = await h.current(h.a);
    assert.equal(scene.body.readInt32BE(), 20002); assert.equal(scene.body.readInt16BE(4), 59); assert.equal(scene.body.readInt16BE(6), 67);
    assert.deepEqual(position(role), { scene: 20002, x: 59, y: 67 });
    assert.equal(role.activeInstance, undefined); assert.equal(role.instances.counts[1], 1);
    assert.equal(role.copper, 100); assert.deepEqual(role.inventory.slots, []);
  }, { stale: true });
});

test('instance real app world travel cannot bypass managed entry requirements', { timeout: 25000 }, async () => {
  await withServer(async h => {
    const before = await h.current(h.a);
    const response = await h.sync(h.a, frame(2041, bytes(w => w.i32(20198))));
    assert.equal(response.some(event => event.id === 102), false, 'C2041 must not enter an instance map outside C651');
    const after = await h.current(h.a);
    assert.deepEqual(position(after), position(before));
    assert.deepEqual(assets(after), assets(before), 'refused world travel cannot charge gold');
    assert.deepEqual(after.instances, before.instances);
    assert.equal(after.activeInstance, undefined);
    assert.ok(response.some(event => event.id === 112 || event.id === 674), 'entry bypass reports a clear error');
  }, { level: 10 });
});

test('instance real app world travel cannot escape an active managed run', { timeout: 25000 }, async () => {
  await withServer(async h => {
    await h.sync(h.a, enter); await h.ready(h.a);
    const before = await h.current(h.a);
    const response = await h.sync(h.a, frame(2041, bytes(w => w.i32(20001))));
    assert.equal(response.some(event => event.id === 102), false, 'C2041 must leave the actor inside its active instance');
    const after = await h.current(h.a);
    assert.deepEqual(position(after), position(before));
    assert.deepEqual(assets(after), assets(before), 'refused travel cannot charge gold');
    assert.deepEqual(after.instances, before.instances);
    assert.deepEqual(after.activeInstance, before.activeInstance);
    assert.ok(response.some(event => event.id === 112 || event.id === 674), 'active-instance travel reports a clear error');
  });
});
