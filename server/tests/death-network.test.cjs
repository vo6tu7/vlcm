const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { WebSocket } = require('ws');

const root = path.resolve(__dirname, '../..');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function frame(id, body = Buffer.alloc(0)) {
  const result = Buffer.alloc(6 + body.length);
  result.writeUInt16BE(result.length);
  result.writeInt32BE(id, 2);
  body.copy(result, 6);
  return result;
}

function i32(value) { const body = Buffer.alloc(4); body.writeInt32BE(value); return body; }

async function waitFor(fn, label, timeout = 5000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await fn()) return;
    await delay(10);
  }
  throw Error('Timed out: ' + label);
}

function mutationState(role) {
  return {
    hp: role.combat.hp,
    reviveAt: role.combat.reviveAt,
    scene: role.scene,
    x: role.x,
    y: role.y,
    inventory: role.inventory,
    copper: role.copper,
    wallet: role.wallet,
    claimed: role.achievements?.claimed || {},
    points: role.achievements?.points || 0,
    onlineBoxNextAt: role.onlineBoxNextAt || 0,
  };
}

async function withDeadServer(run, { roses = 0 } = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mct-death-network-'));
  const stateFile = path.join(directory, 'state.json');
  const role = {
    id: 100001, account: 'death-network', name: 'DeadNetwork', party: 1,
    head: 10, sex: 0, body: 158, level: 10, scene: 20001, x: 85, y: 92,
    copper: 10000, wallet: { gold: 1000, locked: 0 },
    combat: { hp: 0, mp: 500, pp: 100, mpAt: Date.now(), buffs: {},
      cooldowns: {}, castUntil: 0, reviveAt: Date.now() + 60000 },
    inventory: { originalCatalogVersion: 1, pages: 1, cooldown: 0,
      slots: [{ slot: 100, id: 900001, count: 5 }, { slot: 101, id: 900002, count: 5 }] },
  };
  if (roses) role.inventory.slots.push({ slot: 102, id: 1201, count: roses });
  let child, socket;
  let diagnostics = '';
  try {
    await fs.writeFile(stateFile, JSON.stringify({ next: 100002, roles: [role] }));
    const script = [
      'const gamePath=require.resolve("./server/src/gameplay/gameplay.cjs"),makeGame=require(gamePath);let game;',
      'require.cache[gamePath].exports=options=>(game=makeGame(options));',
      'const app=require(process.argv[1]);',
      'app.server.once("listening",()=>process.send({port:app.server.address().port}));',
      'process.on("message",message=>{if(message&&message.type==="shutdown")app.shutdown();',
      'if(message&&message.type==="kill"){const ws=[...app.wss.clients].find(ws=>ws.role?.id===100001);',
      'ws.role.combat.hp=1;game.monsterHurt(ws,{id:500001,type:2,level:100});}});',
      'app.server.once("close",()=>{if(process.connected)process.disconnect();});',
    ].join('');
    child = spawn(process.execPath, ['-e', script, path.join(root, 'server/src/app.cjs')], {
      cwd: root,
      env: { ...process.env, HOST: '127.0.0.1', PORT: '0', STATE_FILE: stateFile,
        MYSQL_URL: '', REDIS_URL: '', TRAINING_DUMMY: '', SAVE_INTERVAL_MS: '60000', ADMIN_SHUTDOWN_TOKEN: '' },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    child.stdout.on('data', chunk => { diagnostics = (diagnostics + chunk).slice(-2000); });
    child.stderr.on('data', chunk => { diagnostics = (diagnostics + chunk).slice(-2000); });
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Server did not start: ' + diagnostics)), 10000);
      child.once('message', message => { clearTimeout(timer); resolve(message.port); });
      child.once('exit', code => { clearTimeout(timer); reject(Error('Server startup exit ' + code + ': ' + diagnostics)); });
    });
    const api = async (route, body) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/${route}`, {
        method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' }, body: JSON.stringify(body),
      });
      assert.equal(response.status, 200, route);
      return response.json();
    };
    const { token } = await api('login', { account: role.account });
    const messages = [];
    socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    socket.on('message', packet => messages.push(packet));
    await once(socket, 'open');
    const hello = Buffer.alloc(8 + Buffer.byteLength(token));
    hello.writeUInt16BE(3);
    hello.writeUInt16BE(Buffer.byteLength(token), 2);
    hello.write(token, 4);
    hello.writeInt32BE(role.id, 4 + Buffer.byteLength(token));
    socket.send(frame(1, hello));
    await waitFor(() => messages.some(packet => packet.readInt32BE(2) === 102), 'scene entry');
    socket.send(frame(2, i32(20001)));
    await waitFor(() => messages.some(packet => packet.readInt32BE(2) === 103), 'ready scene');
    let serial = 0;
    const sync = async (...packets) => {
      // Chat remains usable while dead and provides an ordering barrier after
      // every request, including Pong, which has no dedicated server reply.
      const marker = 'death-network-barrier-' + ++serial;
      const body = Buffer.alloc(3 + Buffer.byteLength(marker));
      body.writeUInt16BE(Buffer.byteLength(marker), 1);
      body.write(marker, 3);
      const begin = messages.length;
      socket.send(Buffer.concat([...packets, frame(4, body)]));
      await waitFor(() => messages.slice(begin).some(packet =>
        packet.readInt32BE(2) === 108 && packet.includes(marker)), 'chat ordering barrier');
      assert.equal(socket.readyState, WebSocket.OPEN, 'dead role remains connected');
      return messages.slice(begin);
    };
    const readRole = async () => (await api('role/list', { token })).roles.find(value => value.id === role.id);
    await sync();
    const initial = await readRole();
    assert.equal(initial.combat.hp, 0, 'fixture is dead after actual login and scene readiness');
    assert.ok(initial.combat.reviveAt > Date.now(), 'revival is not due during the test');
    const kill = async () => {
      const start = messages.length;
      child.send({ type: 'kill' });
      await waitFor(() => messages.slice(start).some(packet => packet.readInt32BE(2) === 680), 'lethal damage opens revive dialog');
      return messages.slice(start);
    };
    await run({ sync, readRole, messages, socket, kill });
  } finally {
    socket?.terminate();
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      if (child.connected) child.send({ type: 'shutdown' });
      const fallback = setTimeout(() => child.kill('SIGKILL'), 6000);
      try { await exited; } finally { clearTimeout(fallback); }
    }
    await fs.rm(directory, { recursive: true, force: true });
  }
}

test('real app restores the death dialog and handles C657 roses and safe-town revival', { timeout: 20000 }, async () => {
  await withDeadServer(async ({ sync, readRole, messages, kill }) => {
    const firstDialog = messages.findIndex(packet => packet.readInt32BE(2) === 680);
    const firstCorpse = messages.findIndex(packet => packet.readInt32BE(2) === 111);
    assert.ok(firstCorpse >= 0 && firstCorpse < firstDialog, 'SceneReady restores corpse before opening S680');
    assert.deepEqual([...messages[firstDialog].subarray(6)], [30, 0]);
    const before = await readRole();
    const here = await sync(frame(657, Buffer.from([1])));
    const revived = await readRole(), stand = here.find(packet => packet.readInt32BE(2) === 115);
    assert.ok(stand, 'production dispatcher emits EntityRevive');
    assert.equal(stand.length, 18);
    assert.equal(stand.readInt16BE(10), before.x); assert.equal(stand.readInt16BE(12), before.y);
    assert.equal(stand.readInt32BE(14), revived.combat.hp);
    assert.ok(revived.combat.hp > 0);
    assert.equal(revived.inventory.slots.find(item => item.id === 1201).count, 1);
    assert.equal(revived.scene, before.scene);
    assert.ok(here.some(packet => packet.readInt32BE(2) === 681));
    await sync(frame(657, Buffer.from([1])));
    assert.equal((await readRole()).inventory.slots.find(item => item.id === 1201).count, 1);

    const death = await kill();
    assert.ok(death.findIndex(p => p.readInt32BE(2) === 111) < death.findIndex(p => p.readInt32BE(2) === 680));
    const town = await sync(frame(657, Buffer.from([2])));
    const entry = town.find(packet => packet.readInt32BE(2) === 102);
    assert.ok(entry, 'town revival uses the real scene transfer');
    assert.equal(entry.readInt32BE(6), 20002);
    await sync(frame(2, i32(20002)));
    const returned = await readRole();
    assert.equal(returned.scene, 20002);
    assert.equal(returned.x, entry.readInt16BE(10)); assert.equal(returned.y, entry.readInt16BE(12));
    assert.ok(returned.combat.hp > 0);
    const health = town.find(packet => packet.readInt32BE(2) === 110);
    assert.equal(returned.combat.hp, health.readInt32BE(14), 'town revival fills maximum HP');
    assert.equal(returned.inventory.slots.find(item => item.id === 1201).count, 1);
    assert.ok(town.some(packet => packet.readInt32BE(2) === 681));
  }, { roses: 2 });
});

test('dead network role can query UI, chat and answer the real server heartbeat', { timeout: 20000 }, async () => {
  await withDeadServer(async ({ sync, readRole, messages, socket }) => {
    const before = mutationState(await readRole());
    const reply = await sync(frame(370));
    assert.ok(reply.some(packet => packet.readInt32BE(2) === 380), 'C370 still returns the character sheet');
    // S10002 is emitted by the real five-second heartbeat timer. C10003 is
    // its Pong; it intentionally has no application-level response packet.
    await waitFor(() => messages.some(packet => packet.readInt32BE(2) === 10002), 'actual server heartbeat', 7000);
    const heartbeat = messages.find(packet => packet.readInt32BE(2) === 10002);
    await sync(frame(10003, heartbeat.subarray(6)));
    assert.equal(socket.readyState, WebSocket.OPEN);
    assert.deepEqual(mutationState(await readRole()), before, 'queries and heartbeat cannot revive or mutate inventory/position');
  });
});

test('dead network role cannot claim an earned achievement through the title dispatcher', { timeout: 20000 }, async () => {
  await withDeadServer(async ({ sync, readRole }) => {
    const before = mutationState(await readRole());
    await sync(frame(573, i32(3001))); // Level 10 achievement is already earned.
    assert.deepEqual(mutationState(await readRole()), before, 'C573 cannot award points, refill HP or grant currency while dead');
  });
});

test('dead network role cannot claim a ready online box through gameplay dispatch', { timeout: 20000 }, async () => {
  await withDeadServer(async ({ sync, readRole }) => {
    const before = mutationState(await readRole());
    assert.equal(before.onlineBoxNextAt, 0, 'fixture has a claimable box rather than a cooldown rejection');
    await sync(frame(535));
    assert.deepEqual(mutationState(await readRole()), before, 'C535 cannot grant items or start its cooldown while dead');
  });
});

test('dead network role cannot move through Stop or future Walk packets', { timeout: 20000 }, async () => {
  await withDeadServer(async ({ sync, readRole }) => {
    const before = mutationState(await readRole());
    const stopBody = Buffer.alloc(5);
    stopBody.writeInt16BE(88); stopBody.writeInt16BE(92, 2);
    const walkBody = Buffer.from([0, 85, 0, 92, 3, 0x33, 0x30, 0]);
    await sync(frame(3, stopBody), frame(10061, walkBody));
    await delay(700); // Long enough for all three ordinary 150px/s steps.
    assert.deepEqual(mutationState(await readRole()), before, 'dead actor has no immediate or queued movement');
  });
});
