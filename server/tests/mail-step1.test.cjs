const { test } = require('node:test');
const assert = require('node:assert/strict');
const createMail = require('../src/gameplay/mail.cjs');
const createInventory = require('../src/gameplay/inventory.cjs');
const { Writer } = require('../src/network/codec.cjs');

const GOT = Object.freeze({ Items: 1, Copper: 2, Gold: 4 });
const FLAGS = Object.freeze({ Read: 1, Gift: 2, Claimed: 4, System: 8 });
const MAX_MONEY = Number.MAX_SAFE_INTEGER;

function setup({ slots = [], copper = 50, gold = 100 } = {}) {
  const role = { id: 810003, name: 'MailStep1', copper, wallet: { gold, locked: 0 },
    inventory: { pages: 1, originalCatalogVersion: 1, slots: structuredClone(slots) } };
  const ws = { role, ready: true }, clients = new Set([ws]);
  const saves = [], inventorySaves = [], packets = [];
  const send = (_, id, fn) => { const w = new Writer(); fn(w); packets.push({ id, body: w.bytes() }); };
  const inventory = createInventory({ send, save: () => inventorySaves.push(structuredClone(role)) });
  const mail = createMail({ send, clients, roles: () => [role], inventory,
    save: () => saves.push(structuredClone(role)) });
  return { role, ws, mail, inventory, saves, inventorySaves, packets,
    issue: overrides => mail.sendMail(role.id, { title: 'System reward', content: 'Step 1 fixture', ...overrides }),
    count: id => role.inventory.slots.filter(it => it.id === id).reduce((sum, it) => sum + it.count, 0),
    clearEffects() { saves.length = 0; inventorySaves.length = 0; packets.length = 0; } };
}

function fillBag(size = 30) {
  return Array.from({ length: size }, (_, index) => ({ slot: 100 + index, id: 2001, count: 1 }));
}

function assertRejectedIssuance(overrides, recipientId) {
  const s = setup(), before = structuredClone(s.role), inventoryBefore = s.role.inventory;
  assert.throws(() => s.mail.sendMail(recipientId === undefined ? s.role.id : recipientId,
    { title: 'Invalid reward', items: [], ...overrides }));
  assert.deepEqual(s.role, before);
  assert.equal(s.role.inventory, inventoryBefore);
  assert.equal(Object.hasOwn(s.role, 'mailbox'), false, 'validation must precede mailbox initialization');
  assert.equal(s.saves.length, 0);
  assert.equal(s.inventorySaves.length, 0);
  assert.equal(s.packets.length, 0);
}

function assertFailure(result, reason, code) {
  assert.equal(result.success, false);
  assert.equal(result.reason, reason);
  assert.equal(result.code, code);
}

function assertClaimRollback(s, before, inventoryBefore, reason, code) {
  assertFailure(s.mail.claim(s.ws, s.role.mailbox[0].id), reason, code);
  assert.deepEqual(s.role, before);
  assert.equal(s.role.inventory, inventoryBefore);
  assert.equal(s.saves.length, 0);
  assert.equal(s.inventorySaves.length, 0);
  assert.equal(s.packets.some(packet => packet.id === 241), false);
}

test('mail step1: invalid or missing recipient throws before mailbox initialization or save', () => {
  for (const recipientId of [999999999, 0, -1, 1.25, NaN, Infinity, '810003', null]) {
    assertRejectedIssuance({}, recipientId);
  }
});

test('mail step1: non-array attachments throw before mailbox initialization or save', () => {
  for (const items of [null, {}, 'items', 1]) assertRejectedIssuance({ items });
});

test('mail step1: unknown attachment definitions throw without creating a mailbox', () => {
  for (const id of [2147483647, -2147483648, '2002']) assertRejectedIssuance({ items: [{ id, count: 1 }] });
});

test('mail step1: nonpositive, fractional and unsafe attachment counts throw without side effects', () => {
  for (const count of [0, -1, 1.5, NaN, Infinity, MAX_MONEY + 1, '1']) {
    assertRejectedIssuance({ items: [{ id: 2002, count }] });
  }
});

test('mail step1: negative, fractional or overflowing copper throws without side effects', () => {
  for (const copper of [-1, 0.5, NaN, Infinity, MAX_MONEY + 1, '1']) assertRejectedIssuance({ copper });
});

test('mail step1: negative, fractional or overflowing gold throws without side effects', () => {
  for (const gold of [-1, 0.5, NaN, Infinity, MAX_MONEY + 1, '1']) assertRejectedIssuance({ gold });
});

test('mail step1: valid system issuance creates rewards without consuming or granting inventory', () => {
  const s = setup(), before = structuredClone(s.role), attachments = [{ id: 2002, count: 1 }];
  let consumes = 0, grants = 0;
  s.inventory.consume = () => { consumes++; throw new Error('system mail must not consume inventory'); };
  s.inventory.grant = () => { grants++; throw new Error('issuance must not claim inventory'); };
  const mail = s.issue({ sender: 'Hệ Thống', items: attachments, copper: 20, gold: 3 });
  assert.ok(mail && Number.isSafeInteger(mail.id));
  assert.equal(s.role.mailbox.length, 1);
  assert.equal(s.role.mailbox[0], mail);
  assert.deepEqual(s.role.inventory, before.inventory);
  assert.deepEqual(s.role.wallet, before.wallet);
  assert.equal(s.role.copper, before.copper);
  assert.equal(consumes, 0);
  assert.equal(grants, 0);
  assert.deepEqual(mail.items.map(item => ({ id: item.id, count: item.count })), attachments);
  attachments[0].count = 99;
  assert.equal(mail.items[0].count, 1, 'mail owns its attachment data');
  assert.equal(s.saves.length, 1);
  assert.equal(s.inventorySaves.length, 0);
});

test('mail step1: deleting unclaimed attachments with confirm zero returns NeedConfirm unchanged', () => {
  for (const reward of [{ items: [{ id: 2002, count: 1 }] }, { copper: 1 }, { gold: 1 }]) {
    const s = setup(), mail = s.issue(reward), before = structuredClone(s.role);
    s.clearEffects();
    assertFailure(s.mail.deleteMail(s.ws, mail.id, 0), 'NeedConfirm', 5);
    assert.deepEqual(s.role, before);
    assert.equal(s.saves.length, 0);
    assert.equal(s.inventorySaves.length, 0);
  }
});

test('mail step1: confirm one deletes an unclaimed reward mail without granting its attachments', () => {
  const s = setup(), mail = s.issue({ items: [{ id: 2002, count: 1 }], copper: 20, gold: 3 });
  const inventoryBefore = structuredClone(s.role.inventory), walletBefore = structuredClone(s.role.wallet), copperBefore = s.role.copper;
  s.clearEffects();
  assert.equal(s.mail.deleteMail(s.ws, mail.id, 1), true);
  assert.deepEqual(s.role.mailbox, []);
  assert.deepEqual(s.role.inventory, inventoryBefore);
  assert.deepEqual(s.role.wallet, walletBefore);
  assert.equal(s.role.copper, copperBefore);
  assert.equal(s.saves.length, 1);
  assert.equal(s.inventorySaves.length, 0);
});

test('mail step1: an empty mail deletes without confirmation', () => {
  const s = setup(), mail = s.issue({ items: [], copper: 0, gold: 0 });
  s.clearEffects();
  assert.equal(s.mail.deleteMail(s.ws, mail.id, 0), true);
  assert.deepEqual(s.role.mailbox, []);
  assert.equal(s.saves.length, 1);
});

test('mail step1: timestamp-claimed, legacy-claimed and fully-got mails delete without confirmation', () => {
  for (const state of [{ claimed: 1700000000000 }, { claimed: true }, { claimed: 0, got: 7 }]) {
    const s = setup(), mail = s.issue({ items: [{ id: 2002, count: 1 }], copper: 1, gold: 1 });
    Object.assign(mail, state);
    s.clearEffects();
    assert.equal(s.mail.deleteMail(s.ws, mail.id, 0), true);
    assert.deepEqual(s.role.mailbox, []);
    assert.equal(s.saves.length, 1);
  }
});

test('mail step1: a full bag rejects the claim as BagFull without changing inventory, money or got', () => {
  const s = setup({ slots: fillBag() });
  s.issue({ items: [2002, 2003, 2011].map(id => ({ id, count: 1 })), copper: 20, gold: 3 });
  const before = structuredClone(s.role), reference = s.role.inventory;
  s.clearEffects();
  assertClaimRollback(s, before, reference, 'BagFull', 3);
});

test('mail step1: third distinct gear in a 28-of-30 bag rolls back the earlier two grants', () => {
  const s = setup({ slots: fillBag(28) });
  s.issue({ items: [2002, 2003, 2011].map(id => ({ id, count: 1 })), copper: 20, gold: 3 });
  const before = structuredClone(s.role), reference = s.role.inventory;
  s.clearEffects();
  assertClaimRollback(s, before, reference, 'BagFull', 3);
});

test('mail step1: copper or gold safe-integer overflow returns MoneyFull and rolls back item grants', () => {
  for (const key of ['copper', 'gold']) {
    const s = setup({ [key]: MAX_MONEY });
    s.issue({ items: [{ id: 2002, count: 1 }], [key]: 1 });
    const before = structuredClone(s.role), reference = s.role.inventory;
    s.clearEffects();
    assertClaimRollback(s, before, reference, 'MoneyFull', 4);
  }
});

test('mail step1: success records only present resource bits, claim timestamp and flags; repeat is Gone', () => {
  for (const reward of [
    { items: [{ id: 2002, count: 1 }], copper: 0, gold: 0, expectedGot: GOT.Items },
    { items: [], copper: 20, gold: 0, expectedGot: GOT.Copper },
    { items: [], copper: 0, gold: 3, expectedGot: GOT.Gold },
    { items: [{ id: 2002, count: 1 }], copper: 20, gold: 3, expectedGot: 7 },
  ]) {
    const { expectedGot, ...payload } = reward;
    const s = setup(), mail = s.issue(payload), copperBefore = s.role.copper, goldBefore = s.role.wallet.gold;
    s.clearEffects();
    const result = s.mail.claim(s.ws, mail.id);
    assert.equal(result.success, true);
    assert.equal(s.count(2002), payload.items.length);
    assert.equal(s.role.copper, copperBefore + payload.copper);
    assert.equal(s.role.wallet.gold, goldBefore + payload.gold);
    assert.equal(mail.got, expectedGot);
    assert.equal(mail.flags & (FLAGS.Read | FLAGS.Gift | FLAGS.Claimed), 7);
    assert.equal(typeof mail.claimed, 'number');
    assert.ok(Number.isSafeInteger(mail.claimed) && mail.claimed > 0);
    assert.equal(mail.read, true);
    assert.ok(s.packets.some(packet => packet.id === 241));
    const after = structuredClone(s.role), saved = s.saves.length, inventorySaved = s.inventorySaves.length;
    assertFailure(s.mail.claim(s.ws, mail.id), 'Gone', 1);
    assert.deepEqual(s.role, after);
    assert.equal(s.saves.length, saved);
    assert.equal(s.inventorySaves.length, inventorySaved);
  }
});

test('mail step1: retrying a partial got mask grants only resources that remain unpaid', () => {
  for (const paid of [GOT.Items | GOT.Copper, GOT.Gold]) {
    const slots = (paid & GOT.Items) ? [{ slot: 100, id: 2002, count: 1 }] : [];
    const s = setup({ slots }), mail = s.issue({ items: [{ id: 2002, count: 1 }], copper: 20, gold: 3 });
    Object.assign(mail, { got: paid, gotLines: paid & GOT.Items ? 1 : 0, claimed: 0,
      flags: FLAGS.System | FLAGS.Gift, read: false });
    const copperBefore = s.role.copper, goldBefore = s.role.wallet.gold;
    s.clearEffects();
    assert.equal(s.mail.claim(s.ws, mail.id).success, true);
    assert.equal(s.count(2002), 1);
    assert.equal(s.role.copper, copperBefore + ((paid & GOT.Copper) ? 0 : 20));
    assert.equal(s.role.wallet.gold, goldBefore + ((paid & GOT.Gold) ? 0 : 3));
    assert.equal(mail.got, 7);
    assert.equal(typeof mail.claimed, 'number');
    assert.ok(mail.claimed > 0);
    assert.equal(mail.flags & 7, 7);
  }
});

module.exports = { setup, fillBag, assertRejectedIssuance, assertFailure, assertClaimRollback, GOT, FLAGS, MAX_MONEY };


test('mail step1: a grant returning false after staged mutation leaves every reward unchanged', () => {
  const s = setup(), mail = s.issue({ items: [{ id: 2002, count: 1 }, { id: 2003, count: 1 }], copper: 20, gold: 3 });
  const before = structuredClone(s.role), reference = s.role.inventory, grant = s.inventory.grant;
  let calls = 0;
  s.inventory.grant = (role, id, count) => { const ok = grant(role, id, count); return ++calls === 2 ? false : ok; };
  s.clearEffects();
  assertClaimRollback(s, before, reference, 'BagFull', 3);
  assert.equal(calls, 2);
  assert.equal(mail.claimed, false);
});

test('mail step1: an unexpected grant exception preserves its identity, stack and all state', () => {
  const s = setup(), mail = s.issue({ items: [{ id: 2002, count: 1 }, { id: 2003, count: 1 }], copper: 20, gold: 3 });
  const before = structuredClone(s.role), reference = s.role.inventory, grant = s.inventory.grant;
  const original = new Error('custom mail grant'), stack = original.stack;
  let calls = 0;
  s.inventory.grant = (role, id, count) => { const ok = grant(role, id, count); if (++calls === 2) throw original; return ok; };
  s.clearEffects();
  assert.throws(() => s.mail.claim(s.ws, mail.id), error => error === original && error.stack === stack);
  assert.deepEqual(s.role, before);
  assert.equal(s.role.inventory, reference);
  assert.equal(s.saves.length, 0);
  assert.equal(s.inventorySaves.length, 0);
});

test('mail step1: a missing wallet uses inventory defaults and every save sees the complete claim', () => {
  const s = setup();
  delete s.role.wallet;
  const mail = s.issue({ items: [{ id: 2002, count: 1 }], copper: 20, gold: 3 });
  s.clearEffects();
  assert.equal(s.mail.claim(s.ws, mail.id).success, true);
  assert.deepEqual(s.role.wallet, { gold: 1003, locked: 0 });
  assert.equal(s.role.copper, 70);
  assert.equal(s.count(2002), 1);
  assert.equal(s.inventorySaves.length, 1);
  assert.equal(s.saves.length, 1);
  for (const snapshot of [...s.inventorySaves, ...s.saves]) {
    assert.deepEqual(snapshot, s.role);
    assert.ok(Number.isSafeInteger(snapshot.mailbox[0].claimed));
  }
});

test('mail step1: inventory save failure rolls back money and mail in addition to inventory', () => {
  const s = setup(), mail = s.issue({ items: [{ id: 2002, count: 1 }], copper: 20, gold: 3 });
  const before = structuredClone(s.role), reference = s.role.inventory, wallet = s.role.wallet, original = new Error('inventory save failed');
  const inventory = createInventory({ send: () => {}, save: () => { throw original; } });
  const system = createMail({ send: () => {}, clients: new Set(), roles: () => [s.role], inventory, save: () => assert.fail('mail save must not run') });
  assert.throws(() => system.claim(s.ws, mail.id), error => error === original);
  assert.deepEqual(s.role, before);
  assert.equal(s.role.inventory, reference);
  assert.equal(s.role.wallet, wallet);
});

test('mail step1: mail save failure restores an otherwise successful inventory and currency commit', () => {
  const s = setup(), mail = s.issue({ items: [{ id: 2002, count: 1 }], copper: 20, gold: 3 });
  const before = structuredClone(s.role), reference = s.role.inventory, wallet = s.role.wallet, original = new Error('mail save failed');
  const system = createMail({ send: () => {}, clients: new Set(), roles: () => [s.role], inventory: s.inventory, save: () => { throw original; } });
  assert.throws(() => system.claim(s.ws, mail.id), error => error === original);
  assert.deepEqual(s.role, before);
  assert.equal(s.role.inventory, reference);
  assert.equal(s.role.wallet, wallet);
});

test('mail step1: partial gotLines never grants an already received attachment again', () => {
  const s = setup({ slots: [{ slot: 100, id: 2002, count: 1 }] });
  const mail = s.issue({ items: [2002, 2003, 2011].map(id => ({ id, count: 1 })) });
  mail.gotLines = 1;
  s.clearEffects();
  assert.equal(s.mail.claim(s.ws, mail.id).success, true);
  for (const id of [2002, 2003, 2011]) assert.equal(s.count(id), 1);
  assert.equal(mail.got, GOT.Items);
  assert.equal(mail.gotLines, 7);
});

test('mail step1: additions at the exact safe balance cap are accepted without rounding', () => {
  const s = setup({ copper: MAX_MONEY - 20, gold: MAX_MONEY - 3 });
  const mail = s.issue({ items: [{ id: 2002, count: 1 }], copper: 20, gold: 3 });
  s.clearEffects();
  assert.equal(s.mail.claim(s.ws, mail.id).success, true);
  assert.equal(s.role.copper, MAX_MONEY);
  assert.equal(s.role.wallet.gold, MAX_MONEY);
});

test('mail step1: stack overflow capacity is shared across the whole reward batch', () => {
  const slots = fillBag(29);
  slots[0] = { slot: 100, id: 30101, count: 9980 };
  const s = setup({ slots });
  s.issue({ items: [{ id: 30101, count: 50 }, { id: 30201, count: 50 }, { id: 2010, count: 5 }] });
  const before = structuredClone(s.role), reference = s.role.inventory;
  s.clearEffects();
  assertClaimRollback(s, before, reference, 'BagFull', 3);
});
