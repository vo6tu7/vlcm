const { test } = require('node:test');
const assert = require('node:assert/strict');
const createInstance = require('../src/gameplay/instance.cjs');
const createInventory = require('../src/gameplay/inventory.cjs');
const { requiredExp, reward } = require('../src/gameplay/progression.cjs');

const origin = { scene: 20014, x: 17, y: 29 };
const fullBag = () => Array.from({ length: 30 }, (_, index) => ({ slot: 100 + index, id: 2001, count: 1 }));
let nextId = 930000;
function harness({ slots = [], transferMode = 'success', rewardFailure } = {}) {
  const role = { id: ++nextId, name: 'InstanceCore', level: 15, exp: requiredExp(15) - 1000, free: 7,
    copper: 12345, wallet: { gold: 50, locked: 10, extra: { value: 1 } }, ...origin,
    inventory: { pages: 1, cooldown: 0, originalCatalogVersion: 1, slots: structuredClone(slots) },
    combat: { hp: 1000, mp: 500, buffs: {}, cooldowns: {} } };
  const ws = { ready: true, readyState: 1, role }, clients = new Set([ws]);
  const saves = [], packets = [], notices = [], transfers = [];
  let transactions = 0, rewardCalls = 0, grantCalls = 0;
  const send = (peer, id) => packets.push({ peer, id });
  const save = () => saves.push(structuredClone(role));
  const inventory = createInventory({ send, save });
  const transaction = inventory.transaction, grant = inventory.grant;
  inventory.transaction = (...args) => { transactions++; return transaction(...args); };
  inventory.grant = (...args) => { grantCalls++; return grant(...args); };
  const transfer = transferMode === 'missing' ? undefined : (peer, scene, point) => {
    transfers.push({ scene, point: point && structuredClone(point) });
    if (transferMode === 'false') return false;
    if (transferMode === 'throw') throw Error('transfer failed');
    Object.assign(peer.role, { scene, ...(point || { x: 7, y: 8 }) });
    return true;
  };
  const manager = createInstance({ send, clients, save, inventory, transfer,
    reward: (draft, exp, copper) => {
      rewardCalls++; const result = reward(draft, exp, copper);
      if (rewardFailure) throw rewardFailure;
      return result;
    },
    notice: (peer, message) => notices.push({ peer, message }) });
  manager.init(role);
  return { manager, ws, role, inventory, saves, packets, notices, transfers,
    transactions: () => transactions, rewards: () => rewardCalls, grants: () => grantCalls };
}
function attempt(operation) {
  try { return { value: operation() }; } catch (error) { return { error }; }
}
function failed(result) {
  assert.ok(result.error || result.value?.ok === false, 'operation must reject without reporting success');
}
function assets(role) {
  return structuredClone({ inventory: role.inventory, wallet: role.wallet, exp: role.exp,
    copper: role.copper, level: role.level, free: role.free, instances: role.instances });
}
function enter(h) {
  const result = h.manager.enter(h.ws, 1); assert.equal(result.ok, true);
  assert.equal(h.role.instances.counts[1], 1); return result;
}

test('instance transaction: a full bag preserves the entire role, progression and active run on completion failure', () => {
  const h = harness({ slots: fullBag() }); enter(h);
  const before = structuredClone(h.role), inventory = h.role.inventory, run = h.role.activeInstance;
  const saves = h.saves.length, transfers = h.transfers.length, transactions = h.transactions();
  failed(attempt(() => h.manager.complete(h.ws)));
  assert.deepEqual(h.role, before, 'inventory, EXP, copper, level, free points and run must all roll back');
  assert.equal(h.role.inventory, inventory); assert.equal(h.role.activeInstance, run);
  assert.equal(h.saves.length, saves, 'failed completion must not persist partial rewards');
  assert.equal(h.transfers.length, transfers, 'failed reward must leave the player inside the run');
  assert.ok(h.transactions() > transactions, 'completion must use the real inventory.transaction guard');
});

test('instance transaction: freeing a slot lets the failed completion retry and grant exactly once', () => {
  const h = harness({ slots: fullBag() }); enter(h);
  failed(attempt(() => h.manager.complete(h.ws)));
  h.role.inventory.slots.pop();
  const expected = structuredClone(h.role), definition = h.manager.definitions[1];
  reward(expected, definition.expReward, definition.copperReward);
  const transactions = h.transactions(), result = h.manager.complete(h.ws);
  assert.equal(result.ok, true);
  for (const key of ['exp', 'copper', 'level', 'free']) assert.equal(h.role[key], expected[key], key + ' granted exactly once');
  assert.ok(h.role.level > 15, 'fixture must exercise level/free-point changes as part of reward');
  assert.equal(h.role.activeInstance, undefined);
  assert.equal(h.role.instances.counts[1], 1, 'completion and retry do not charge an extra turn');
  assert.equal(h.role.inventory.slots.filter(it => it.id === definition.itemReward).reduce((sum, it) => sum + it.count, 0), 1);
  assert.ok(h.transactions() > transactions, 'successful retry must use inventory.transaction too');
  const completed = structuredClone(h.role), grantCalls = h.grants(), rewardCalls = h.rewards();
  failed(attempt(() => h.manager.complete(h.ws)));
  assert.deepEqual(h.role, completed); assert.equal(h.grants(), grantCalls); assert.equal(h.rewards(), rewardCalls);
});

test('instance transaction: successful completion goes through the injected real transaction API', () => {
  const h = harness(); enter(h); const count = h.transactions();
  assert.equal(h.manager.complete(h.ws).ok, true);
  assert.ok(h.transactions() > count, 'inventory.transaction must be called, not only raw grant');
  assert.equal(h.role.inventory.slots.find(it => it.id === 2010)?.count, 1);
});

test('instance transaction: false, throwing and missing transfer never consume an entry or create a run', async t => {
  for (const transferMode of ['false', 'throw', 'missing']) await t.test(transferMode, () => {
    const h = harness({ transferMode }), before = structuredClone(h.role);
    failed(attempt(() => h.manager.enter(h.ws, 1)));
    assert.deepEqual(h.role, before); assert.equal(h.role.activeInstance, undefined);
    assert.equal(h.role.instances.counts[1] || 0, 0); assert.equal(h.saves.length, 0);
    assert.equal(h.rewards(), 0); assert.equal(h.grants(), 0);
  });
});

test('instance transaction: entry records the precise origin and completion returns to its map and coordinates', () => {
  const h = harness(); enter(h);
  assert.deepEqual(h.role.activeInstance.returnTo, origin);
  assert.equal(h.role.scene, h.manager.definitions[1].sceneId);
  assert.equal(h.manager.complete(h.ws).ok, true);
  assert.deepEqual(h.transfers.at(-1), { scene: origin.scene, point: { x: origin.x, y: origin.y } });
  assert.deepEqual({ scene: h.role.scene, x: h.role.x, y: h.role.y }, origin);
});

test('instance transaction: leaving returns to the precise origin without awarding or refunding assets', () => {
  const h = harness(); enter(h); const before = assets(h.role);
  assert.equal(typeof h.manager.leave, 'function');
  assert.equal(h.manager.leave(h.ws).ok, true);
  assert.deepEqual(h.transfers.at(-1), { scene: origin.scene, point: { x: origin.x, y: origin.y } });
  assert.deepEqual({ scene: h.role.scene, x: h.role.x, y: h.role.y }, origin);
  assert.equal(h.role.activeInstance, undefined); assert.deepEqual(assets(h.role), before);
  assert.equal(h.rewards(), 0); assert.equal(h.grants(), 0);
  const ended = structuredClone(h.role), transfers = h.transfers.length;
  failed(attempt(() => h.manager.leave(h.ws))); failed(attempt(() => h.manager.complete(h.ws)));
  assert.deepEqual(h.role, ended); assert.equal(h.transfers.length, transfers);
});

test('instance transaction: disconnect clears the run once without reward, item grants or turn refunds', () => {
  const h = harness(); enter(h); const before = assets(h.role);
  assert.equal(typeof h.manager.onDisconnect, 'function');
  h.ws.ready = false; h.manager.onDisconnect(h.ws);
  assert.equal(h.role.activeInstance, undefined); assert.deepEqual(assets(h.role), before);
  assert.equal(h.role.instances.counts[1], 1); assert.equal(h.rewards(), 0); assert.equal(h.grants(), 0);
  h.manager.onDisconnect(h.ws);
  failed(attempt(() => h.manager.complete(h.ws)));
  assert.equal(h.role.activeInstance, undefined); assert.deepEqual(assets(h.role), before);
  assert.equal(h.rewards(), 0); assert.equal(h.grants(), 0);
});

test('instance transaction: a reward that changes progression then throws cannot leak levels or items', () => {
  const h = harness({ rewardFailure: Error('reward crashed after mutation') }); enter(h);
  const before = structuredClone(h.role), inventory = h.role.inventory, run = h.role.activeInstance;
  const saves = h.saves.length, transfers = h.transfers.length;
  failed(attempt(() => h.manager.complete(h.ws)));
  assert.deepEqual(h.role, before); assert.equal(h.role.inventory, inventory); assert.equal(h.role.activeInstance, run);
  assert.equal(h.saves.length, saves); assert.equal(h.transfers.length, transfers);
});
