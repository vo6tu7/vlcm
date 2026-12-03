const { test } = require('node:test');
const assert = require('node:assert/strict');
const { isAlive, canHandlePacket, READ_ONLY_PACKETS, MUTATING_PACKETS } = require('../src/gameplay/alive.cjs');

// This is the reviewed protocol contract, independent of the exported sets.
// Chat/voice transport and harmless panel bookkeeping remain available while
// dead. Only explicitly classified gameplay mutations require a living actor.
const readOnly = [
  1, 2, 4, 7, 9,                         // handshake, ready, chat, log, leave
  266, 269, 307, 370, 407,               // shop panel, item/task/stat/friend reads
  430, 431, 432, 433,                    // team queries
  450, 451, 452, 453, 472, 473, 474,     // guild queries and guild chat
  500, 501, 502, 503, 504, 505, 506, 507, // ranking reads / existing notices
  530, 533, 536, 539, 543,               // welfare panels, never reward claims
  570, 571, 574, 575, 576,               // achievement/title views
  650,                                 // instance list
  740, 840, 842, 843, 844, 950, 951,     // meridian/biguan, mall, activities
  880, 889,                            // read marriage target/spouse panels
  1191, 1192, 1240, 1241,               // passive/head and gift views
  1340, 1341, 1663, 1762, 1800, 1803,   // mount previews, item definitions, guild reads
  1980, 2040, 2320, 2321, 2322,         // power, travel quote, voice chat
  2400, 2401,                           // mail List/Read allowed during death
  10002, 10003, 40301,                   // ping/pong/heartbeat
];
const mutating = [
  3, 6, 200, 201,                       // stop, attack, cast, skill slot
  260, 261, 262, 263, 264, 265, 267, 268, // use/equip/drop/split/sort/expand/buy/sell
  300, 302, 303, 304, 305,               // NPC talk also completes quest objectives
  351, 352, 353, 354, 355, 357,         // mounts, capture and meditation
  371, 372, 392, 393, 394,               // points and friend mutations
  420, 421, 422, 423, 424, 425, 426, 427, 428, 429, // team mutations
  455, 456, 457, 458, 459, 460, 461, 462, 463, 464, 465, 466, 467, 471,
  531, 532, 534, 535, 537, 538, 541,     // welfare claims, sign-in and codes
  572, 573, 577, 578,                    // title choices and achievement claims
  651, 652, 654, 655, 657,              // instance entry, answer, portal, leave and revive
  741, 744, 819, 841, 870,               // meridian, biguan claim, jump, mall buy, trade
  885, 887, 895,                        // propose, answer and divorce mutate relations/money
  1120, 1121, 1122, 1200, 1201, 1242,   // auto settings/start, head, skill/gift claims
  1342, 1343, 1344, 1345, 1347,         // mount changes; 1345 has a query sub-action
  1760, 1761, 1763, 1764, 1765,         // mount equipment and consumables
  1801, 1804, 1806, 2041, 2080, 2520,   // guild, travel, mount cast/illusion change
  10051, 10061,                         // portal and walking
];
const mixedQuery = id => id === 1345 ? Buffer.from([0]) : Buffer.alloc(5);
const action = Buffer.from([1, 0, 0, 0, 0]);
const sorted = values => [...values].sort((a, b) => a - b);

// Policy changed 2026-11-30: mail List (2400) and Read (2401) added to DEAD_ALLOWED_PACKETS — read-only mail ops allowed during death. Old expectation (reject) was correct under previous policy.
test('alive policy has explicit reviewed whitelist and blacklist without overlapping IDs', () => {
  assert.ok(READ_ONLY_PACKETS instanceof Set);
  assert.ok(MUTATING_PACKETS instanceof Set);
  assert.deepEqual(sorted(READ_ONLY_PACKETS), sorted(readOnly));
  assert.deepEqual(sorted(MUTATING_PACKETS), sorted(mutating));
  for (const id of READ_ONLY_PACKETS) assert.equal(MUTATING_PACKETS.has(id), false, `overlap ${id}`);
});

test('missing HP is alive; zero/negative HP is dead; positive HP is alive', () => {
  assert.equal(isAlive(null), false);
  assert.equal(isAlive(undefined), false);
  for (const role of [{}, { combat: {} }, { combat: { hp: undefined } }]) assert.equal(isAlive(role), true);
  for (const hp of [1, 0.1, 1000]) assert.equal(isAlive({ combat: { hp } }), true);
  for (const hp of [0, -1, -100]) assert.equal(isAlive({ combat: { hp } }), false);
});

test('missing roles never receive packet permission from the policy', () => {
  for (const role of [null, undefined]) {
    for (const id of [...readOnly, ...mutating, 99999]) assert.equal(canHandlePacket(role, id, action), false);
  }
});

for (const id of readOnly) {
  test(`dead role may send read/UI/chat/control packet ${id}`, () => {
    assert.equal(canHandlePacket({ combat: { hp: 0 } }, id, Buffer.alloc(0)), true);
    assert.equal(canHandlePacket({ combat: { hp: -1 } }, id, Buffer.alloc(0)), true);
  });
}

for (const id of mutating) {
  test(`dead role cannot send gameplay mutation packet ${id}`, () => {
    assert.equal(canHandlePacket({ combat: { hp: 0 } }, id, action), false);
    assert.equal(canHandlePacket({ combat: { hp: -1 } }, id, action), false);
  });
}

test('living and uninitialized roles retain access to every reviewed packet', () => {
  for (const role of [{ combat: { hp: 1 } }, {}, { combat: {} }]) {
    for (const id of [...readOnly, ...mutating]) {
      assert.equal(canHandlePacket(role, id, action), true, `alive packet ${id}`);
    }
  }
});

test('mixed mount packets allow only the exact read sub-action while dead', () => {
  const role = { combat: { hp: 0 } };
  for (const id of [1345, 2520]) {
    assert.equal(canHandlePacket(role, id, mixedQuery(id)), true, `query ${id}`);
    for (const act of [1, 2, 3, 4, 255]) {
      const body = Buffer.from(mixedQuery(id)); body[0] = act;
      assert.equal(canHandlePacket(role, id, body), false, `mutation ${id}/${act}`);
    }
    for (const body of [undefined, null, Buffer.alloc(0), Buffer.alloc(2), Buffer.alloc(6)]) {
      assert.equal(canHandlePacket(role, id, body), false, `malformed query ${id}`);
    }
    // Permission checks must not replace normal packet validation for living roles.
    assert.equal(canHandlePacket({ combat: { hp: 1 } }, id, undefined), true);
  }
});

test('dead instance actors may only request the two exact revive modes', () => {
  const role = { combat: { hp: 0 } };
  for (const mode of [1, 2]) assert.equal(canHandlePacket(role, 657, Buffer.from([mode])), true);
  for (const body of [undefined, null, Buffer.alloc(0), Buffer.from([0]), Buffer.from([3]), Buffer.from([255]), Buffer.from([1, 0])]) {
    assert.equal(canHandlePacket(role, 657, body), false, 'malformed or unsupported revive mode');
  }
});

// Policy changed 2026-11-28: default-allow → default-deny for unclassified packets during death state. Old expectation (true) was correct under previous policy.
test('unknown and currently unsupported packet IDs are rejected while dead and retain living dispatch', () => {
  // 306, 1346 and 1805 are known no-op/unsupported branches, not actual mutations.
  for (const id of [-2147483648, -1, 0, 8, 10, 306, 653, 656, 658, 999, 1346, 1805, 99999, 2147483647]) {
    assert.equal(READ_ONLY_PACKETS.has(id), false);
    assert.equal(MUTATING_PACKETS.has(id), false);
    assert.equal(canHandlePacket({ combat: { hp: 0 } }, id, action), false, `unknown ${id}`);
    assert.equal(canHandlePacket({ combat: { hp: 1 } }, id, action), true, `alive unknown ${id}`);
  }
});

test('policy is pure and a later revive immediately restores mutation permission', () => {
  const role = { combat: { hp: 0 }, copper: 123, inventory: { slots: [] } };
  const before = structuredClone(role), body = Buffer.from(action);
  for (const id of [...readOnly, ...mutating, 99999]) canHandlePacket(role, id, body);
  assert.deepEqual(role, before);
  assert.deepEqual(body, action);
  assert.equal(canHandlePacket(role, 200, body), false);
  role.combat.hp = 1;
  assert.equal(canHandlePacket(role, 200, body), true);
});
