const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const createInventory = require('../src/gameplay/inventory.cjs');

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function setup(slots = []) {
  const role = { id: 810001, wallet: { gold: 100, locked: 0 }, quests: { active: [] },
    inventory: { pages: 1, cooldown: 0, originalCatalogVersion: 1, slots } };
  const saved = [];
  const inventory = createInventory({ send: () => {}, save: () => saved.push(structuredClone(role)) });
  return { role, saved, inventory };
}
function unchanged(s, before, reference) {
  assert.deepEqual(s.role, before);
  assert.equal(hash(s.role.inventory), hash(before.inventory));
  assert.equal(s.role.inventory, reference);
  assert.equal(s.saved.length, 0);
}

test('transaction a: third grant in a 28/30 bag aborts all three grants', () => {
  const slots = Array.from({ length: 28 }, (_, i) => ({ slot: 100 + i, id: 2001, count: 1 }));
  const s = setup(slots), before = structuredClone(s.role), reference = s.role.inventory, attempted = [];
  assert.throws(() => s.inventory.transaction(s.role, tx => {
    for (const id of [2002, 2003, 2011]) {
      attempted.push(id);
      assert.equal(tx.grant(id, 1), true);
    }
  }), /TransactionAborted: .*grant/);
  assert.deepEqual(attempted, [2002, 2003, 2011]);
  assert.equal(s.role.inventory.slots.length, 28);
  unchanged(s, before, reference);
});

test('transaction b: explicit throw preserves the original error, stack and complete state', () => {
  const s = setup([{ slot: 100, id: 2001, count: 1, opts: [{ type: 9, val: 2 }] }]);
  const before = structuredClone(s.role), reference = s.role.inventory;
  const original = new Error('custom'), stack = original.stack;
  assert.throws(() => s.inventory.transaction(s.role, tx => {
    tx.grant(2002, 1);
    tx.hasItem(100, 1).opts[0].val = 999;
    throw original;
  }), error => error === original && error.stack === stack);
  unchanged(s, before, reference);
});

test('transaction c: consuming a missing slot aborts earlier successful grants', () => {
  const s = setup(), before = structuredClone(s.role), reference = s.role.inventory;
  assert.throws(() => s.inventory.transaction(s.role, tx => {
    tx.grant(2002, 1);
    tx.consume(999, 1);
  }), /TransactionAborted: .*consume/);
  unchanged(s, before, reference);
});

test('transaction d: two grants and one consume commit together and save once', () => {
  const s = setup([{ slot: 100, id: 2001, count: 1 }]), reference = s.role.inventory;
  const result = s.inventory.transaction(s.role, tx => {
    assert.equal(tx.grant(2002, 1), true);
    assert.equal(tx.grant(2003, 1), true);
    assert.equal(tx.consume(100, 1), true);
    assert.equal(s.role.inventory, reference);
    assert.deepEqual(s.role.inventory.slots, [{ slot: 100, id: 2001, count: 1 }]);
    assert.equal(s.saved.length, 0);
    return 'committed';
  });
  assert.equal(result, 'committed');
  assert.deepEqual(s.role.inventory.slots.map(it => it.id), [2002, 2003]);
  assert.notEqual(s.role.inventory, reference);
  assert.equal(s.saved.length, 1);
  assert.deepEqual(s.saved[0], s.role);
});

test('transaction e: nesting is rejected and the outer transaction rolls back', () => {
  const s = setup(), before = structuredClone(s.role), reference = s.role.inventory;
  assert.throws(() => s.inventory.transaction(s.role, tx => {
    tx.grant(2002, 1);
    s.inventory.transaction(s.role, nested => nested.grant(2003, 1));
  }), /nested transaction/i);
  unchanged(s, before, reference);
});

test('transaction f: consecutive transactions commit independently without shared inventory objects', () => {
  const s = setup();
  s.inventory.transaction(s.role, tx => tx.grant(2002, 1));
  const first = s.role.inventory;
  s.inventory.transaction(s.role, tx => {
    tx.grant(2003, 1);
    tx.consume(100, 1);
  });
  assert.equal(s.saved.length, 2);
  assert.deepEqual(first.slots, [{ slot: 100, id: 2002, count: 1 }]);
  assert.deepEqual(s.saved[0].inventory, first);
  assert.deepEqual(s.role.inventory.slots, [{ slot: 101, id: 2003, count: 1 }]);
  assert.notEqual(s.role.inventory, first);
  assert.notEqual(s.role.inventory.slots, first.slots);
});


test('transaction rejects a returned Promise and keeps the staged grants discarded', async () => {
  const s = setup(), before = structuredClone(s.role), reference = s.role.inventory;
  let escaped;
  assert.throws(() => s.inventory.transaction(s.role, tx => {
    escaped = tx;
    tx.grant(2002, 1);
    return Promise.reject(new Error('invalid async result'));
  }), /transaction must be sync/);
  await new Promise(resolve => setImmediate(resolve));
  assert.throws(() => escaped.grant(2003, 1), /transaction is closed/);
  unchanged(s, before, reference);
  s.inventory.transaction(s.role, tx => tx.grant(2003, 1));
  assert.equal(s.saved.length, 1, 'async rejection must release the transaction guard');
});

test('transaction rejects an async callback before executing it', () => {
  const s = setup(), before = structuredClone(s.role), reference = s.role.inventory;
  let entered = false;
  assert.throws(() => s.inventory.transaction(s.role, async tx => {
    entered = true;
    tx.grant(2002, 1);
  }), /transaction must be sync/);
  assert.equal(entered, false);
  unchanged(s, before, reference);
});

test('transaction remains aborted when the callback catches a failed grant', () => {
  const s = setup(), before = structuredClone(s.role), reference = s.role.inventory;
  assert.throws(() => s.inventory.transaction(s.role, tx => {
    tx.grant(2002, 1);
    assert.throws(() => tx.grant(-999999, 1), /TransactionAborted/);
  }), /TransactionAborted: .*grant/);
  unchanged(s, before, reference);
});

test('transaction nesting on another role is rejected even when caught by the outer callback', () => {
  const a = setup(), b = setup(), before = structuredClone(a.role), reference = a.role.inventory;
  assert.throws(() => a.inventory.transaction(a.role, tx => {
    tx.grant(2002, 1);
    assert.throws(() => b.inventory.transaction(b.role, inner => inner.grant(2003, 1)), /nested transaction/i);
  }), /nested transaction/i);
  unchanged(a, before, reference);
  assert.deepEqual(b.role.inventory.slots, []);
  assert.equal(b.saved.length, 0);
});

test('transaction stages inventory initialization and wallet defaults before an abort', () => {
  const s = setup();
  delete s.role.inventory;
  delete s.role.wallet;
  const before = structuredClone(s.role);
  assert.throws(() => s.inventory.transaction(s.role, tx => {
    tx.grant(2002, 1);
    tx.consume(999, 1);
  }), /TransactionAborted/);
  assert.deepEqual(s.role, before);
  assert.equal(s.saved.length, 0);
  s.inventory.transaction(s.role, tx => tx.grant(2002, 1));
  assert.deepEqual(s.role.wallet, { gold: 1000, locked: 0 });
  assert.equal(s.saved.length, 1);
});

test('transaction query methods are read-only and nested item metadata is detached on commit', () => {
  const s = setup([{ slot: 100, id: 2001, count: 1, opts: [{ type: 9, val: 2 }] }]);
  const before = structuredClone(s.role), quests = s.role.quests, wallet = s.role.wallet;
  assert.equal(s.inventory.hasSpace(s.role, 2002, 1), true);
  assert.equal(s.inventory.hasSpace(s.role, -999999, 1), false);
  assert.deepEqual(s.role, before);
  let escaped, item;
  s.inventory.transaction(s.role, tx => {
    escaped = tx;
    assert.equal(tx.hasSpace(2002, 1), true);
    assert.equal(tx.hasSpace(-999999, 1), false);
    item = tx.hasItem(100, 1);
    item.opts[0].val = 9;
    tx.grant(2002, 1);
  });
  assert.equal(s.role.inventory.slots[0].opts[0].val, 9);
  item.opts[0].val = 123;
  assert.equal(s.role.inventory.slots[0].opts[0].val, 9);
  assert.throws(() => escaped.consume(100, 1), /transaction is closed/);
  assert.equal(s.role.quests, quests);
  assert.equal(s.role.wallet, wallet);
  assert.equal(s.saved.length, 1);
});

test('transaction restores inventory and missing-wallet state when save throws', () => {
  const role = { id: 810002 }, before = structuredClone(role), original = new Error('save failed');
  const inventory = createInventory({ send: () => {}, save: () => { throw original; } });
  assert.throws(() => inventory.transaction(role, tx => tx.grant(2002, 1)), error => error === original);
  assert.deepEqual(role, before);
});


test('transaction cannot commit a partially mutating operation whose thrown error was caught', () => {
  const s = setup(), before = structuredClone(s.role), reference = s.role.inventory;
  const grant = s.inventory.grant, original = new Error('grant failed after mutation');
  s.inventory.grant = (role, id, count) => { grant(role, id, count); throw original; };
  assert.throws(() => s.inventory.transaction(s.role, tx => {
    assert.throws(() => tx.grant(2002, 1), error => error === original);
  }), error => error === original);
  unchanged(s, before, reference);
});
