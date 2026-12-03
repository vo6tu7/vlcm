const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { WebSocket } = require('ws');
const { World } = require('../src/world/world.cjs');
const { Writer } = require('../src/network/codec.cjs');
const policy = require('../src/gameplay/alive.cjs');
const UNKNOWN_PACKET = 99999;

test('default-deny whitelist contains reviewed reads, conditional mount queries and instance revive', () => {
  assert.ok(policy.DEAD_ALLOWED_PACKETS instanceof Set);
  assert.deepEqual([...policy.DEAD_ALLOWED_PACKETS].sort((a, b) => a - b),
    [...policy.READ_ONLY_PACKETS, 657, 1345, 2520].sort((a, b) => a - b));
  for (const id of [2, 4, 370, 10002, 10003, 40301]) assert.ok(policy.DEAD_ALLOWED_PACKETS.has(id));
  assert.equal(policy.DEAD_ALLOWED_PACKETS.has(UNKNOWN_PACKET), false);
});

test('default-deny rejects an unclassified packet for zero or negative HP', () => {
  assert.equal(policy.READ_ONLY_PACKETS.has(UNKNOWN_PACKET), false);
  assert.equal(policy.MUTATING_PACKETS.has(UNKNOWN_PACKET), false);
  for (const hp of [0, -1]) assert.equal(policy.canHandlePacket({ combat: { hp } }, UNKNOWN_PACKET, Buffer.alloc(0)), false);
});

test('default-deny keeps normal dispatch for living actors and uninitialized HP', () => {
  for (const role of [{ combat: { hp: 1 } }, {}, { combat: {} }]) {
    assert.equal(policy.canHandlePacket(role, UNKNOWN_PACKET, Buffer.alloc(0)), true);
  }
});

test('default-deny conditional whitelist entries never permit their mutating sub-actions', () => {
  for (const [id, length] of [[1345, 1], [2520, 5]]) {
    const body = Buffer.alloc(length), role = { combat: { hp: 0 } };
    assert.equal(policy.canHandlePacket(role, id, body), true);
    body[0] = 1;
    assert.equal(policy.canHandlePacket(role, id, body), false);
    assert.equal(policy.canHandlePacket(role, id, Buffer.alloc(0)), false);
  }
});

test('default-deny gameplay entry rejects unknown packets before side effects and records a warning', t => {
  const warning = t.mock.method(console, 'warn', () => {}), packets = [];
  const ws = { ready: true, role: { id: 100001, level: 10, party: 1, scene: 20001, x: 90, y: 94 } };
  const game = require('../src/gameplay/gameplay.cjs')({ clients: new Set([ws]),
    world: new World({ enter: () => {}, leave: () => {} }), save: () => assert.fail('must not save'),
    send: (_, id, fn) => { const w = new Writer(); fn(w); packets.push(id); } });
  try {
    game.init(ws.role); ws.role.combat.hp = 0;
    const before = structuredClone(ws.role);
    assert.equal(game.handle(ws, UNKNOWN_PACKET, Buffer.alloc(0)), true);
    assert.deepEqual(ws.role, before); assert.equal(ws.lastActionTime, undefined);
    assert.deepEqual(packets, [112]);
    assert.equal(warning.mock.callCount(), 1);
    assert.match(warning.mock.calls[0].arguments.join(' '), /\[death-state\].*packet=99999.*role=100001/);
  } finally { game.effects.close(); game.jump.close(); }
});

test('default-deny inventory entry warns for a rejected dead-state mutation without consuming items', t => {
  const warning = t.mock.method(console, 'warn', () => {});
  const role = { id: 100001, combat: { hp: 0 }, wallet: { gold: 0, locked: 0 },
    inventory: { pages: 1, originalCatalogVersion: 1, slots: [{ slot: 100, id: 900001, count: 2 }] } };
  const inventory = require('../src/gameplay/inventory.cjs')({ send: () => {}, save: () => assert.fail('must not save') });
  const before = structuredClone(role);
  inventory.handle({ role }, 260, new Writer().i32(900001).i16(100).i32(1).bytes());
  assert.deepEqual(role, before); assert.equal(warning.mock.callCount(), 1);
  assert.match(warning.mock.calls[0].arguments.join(' '), /\[death-state\].*packet=260.*role=100001/);
});

function frame(id, body = Buffer.alloc(0)) {
  const packet = Buffer.alloc(6 + body.length);
  packet.writeUInt16BE(packet.length); packet.writeInt32BE(id, 2); body.copy(packet, 6);
  return packet;
}
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(predicate, label) {
  const end = Date.now() + 5000;
  while (Date.now() < end) { if (predicate()) return; await delay(10); }
  throw Error('Timed out: ' + label);
}

test('default-deny real dispatcher rejects a fake packet, logs once, and still permits UI and chat', { timeout: 20000 }, async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mct-default-deny-'));
  const stateFile = path.join(directory, 'state.json'), root = path.resolve(__dirname, '../..');
  const role = { id: 100001, account: 'default-deny-test', name: 'DefaultDeny', party: 1, head: 10,
    sex: 0, body: 158, level: 10, scene: 20001, x: 85, y: 92,
    combat: { hp: 0, mp: 500, pp: 100, buffs: {}, cooldowns: {}, castUntil: 0, reviveAt: Date.now() + 60000 },
    inventory: { pages: 1, originalCatalogVersion: 1, slots: [] } };
  let child, socket;
  const warnings = [], messages = [];
  try {
    await fs.writeFile(stateFile, JSON.stringify({ next: 100002, roles: [role] }));
    const script = 'const warn=console.warn;console.warn=(...a)=>{warn(...a);if(process.connected)process.send({warning:a.join(" ")});};' +
      'const app=require(process.argv[1]);app.server.once("listening",()=>process.send({port:app.server.address().port}));' +
      'process.on("message",m=>{if(m?.shutdown)app.shutdown();});app.server.once("close",()=>{if(process.connected)process.disconnect();});';
    child = spawn(process.execPath, ['-e', script, path.join(root, 'server/src/app.cjs')], {
      cwd: root, env: { ...process.env, HOST: '127.0.0.1', PORT: '0', STATE_FILE: stateFile,
        MYSQL_URL: '', REDIS_URL: '', TRAINING_DUMMY: '', SAVE_INTERVAL_MS: '60000', ADMIN_SHUTDOWN_TOKEN: '' },
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    child.on('message', m => { if (m.warning) warnings.push(m.warning); });
    const port = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('server startup timeout')), 10000);
      child.on('message', m => { if (m.port) { clearTimeout(timeout); resolve(m.port); } });
      child.once('exit', code => { clearTimeout(timeout); reject(Error('server startup exit ' + code)); });
    });
    const api = async (route, body) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/${route}`, {
        method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' }, body: JSON.stringify(body),
      });
      assert.equal(response.status, 200); return response.json();
    };
    const { token } = await api('login', { account: role.account });
    socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    socket.on('message', b => messages.push(b)); await once(socket, 'open');
    const hello = new Writer().u16(3).str(token).i32(role.id).bytes();
    socket.send(frame(1, hello));
    await waitFor(() => messages.some(b => b.readInt32BE(2) === 102), 'scene entry');
    socket.send(frame(2, new Writer().i32(20001).bytes()));
    await waitFor(() => messages.some(b => b.readInt32BE(2) === 103), 'scene ready');
    const read = async () => (await api('role/list', { token })).roles.find(r => r.id === role.id);
    const pick = r => ({ hp: r.combat.hp, reviveAt: r.combat.reviveAt, inventory: r.inventory,
      scene: r.scene, x: r.x, y: r.y, wallet: r.wallet, copper: r.copper });
    const before = pick(await read()), begin = messages.length;
    assert.equal(before.hp, 0);
    const marker = 'default-deny-barrier';
    socket.send(Buffer.concat([frame(UNKNOWN_PACKET), frame(370), frame(4, new Writer().u8(0).str(marker).bytes())]));
    await waitFor(() => messages.slice(begin).some(b => b.readInt32BE(2) === 108 && b.includes(marker)), 'chat barrier');
    const reply = messages.slice(begin);
    assert.ok(reply.some(b => b.readInt32BE(2) === 112 && b.includes('tử vong')), 'unknown packet must receive death-state rejection');
    assert.ok(reply.some(b => b.readInt32BE(2) === 380), 'read-only UI remains available');
    await waitFor(() => warnings.some(w => w.includes('packet=99999')), 'death rejection warning');
    assert.deepEqual(warnings, ['[death-state] rejected packet=99999 role=100001'], 'log the network rejection exactly once and never log allowed UI/chat');
    assert.deepEqual(pick(await read()), before); assert.equal(socket.readyState, WebSocket.OPEN);
  } finally {
    socket?.terminate();
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit'), timeout = setTimeout(() => child.kill('SIGKILL'), 6000);
      if (child.connected) child.send({ shutdown: true });
      try { await exited; } finally { clearTimeout(timeout); }
    }
    await fs.rm(directory, { recursive: true, force: true });
  }
});
