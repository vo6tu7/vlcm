const { test } = require('node:test');
const assert = require('node:assert/strict');
const createWelfare = require('../src/gameplay/welfare.cjs');

// Gift codes are short and guessable (VIP888, TANTHU). A role may only guess a
// few times before the code panel locks for a while.
function setup() {
  const notices = [];
  const role = { id: 160001, name: 'CodeTester', copper: 0, wallet: { gold: 0, locked: 0 },
    inventory: { pages: 1, slots: [] }, redeemedCodes: {} };
  const welfare = createWelfare({
    send: () => {}, save: () => {}, roles: () => [role], clients: new Set(),
    inventory: { grant: () => true, snapshot: () => {} },
    notice: (ws, text) => notices.push(text),
  });
  const ws = { role, ready: true };
  const redeem = code => {
    const body = Buffer.alloc(2 + Buffer.byteLength(code));
    body.writeUInt16BE(Buffer.byteLength(code), 0);
    body.write(code, 2);
    return welfare.handle(ws, 541, body);
  };
  return { role, notices, redeem };
}

test('wrong gift codes lock the panel after five attempts', () => {
  const s = setup();
  for (let i = 1; i <= 5; i++) {
    assert.equal(s.redeem('SAIMA' + i), true);
    assert.equal(s.notices.at(-1), 'Mã Giftcode không tồn tại hoặc đã hết hạn!');
  }
  assert.ok(s.role.codeGuard.blockedUntil > Date.now(), 'the guard must arm after five misses');

  // A valid code is refused while the guard is armed, and nothing is granted.
  const copperBefore = s.role.copper;
  s.redeem('VIP888');
  assert.equal(s.notices.at(-1), 'Nhập sai quá nhiều lần, thử lại sau ít phút.');
  assert.equal(s.role.copper, copperBefore);
  assert.deepEqual(s.role.redeemedCodes, {});
});

test('a valid gift code still works before the guard is armed', () => {
  const s = setup();
  s.redeem('SAI');
  s.redeem('VIP888');
  assert.equal(s.role.redeemedCodes.VIP888 !== undefined, true, 'the code is marked as used');
  assert.ok(s.role.copper > 0, 'the reward is paid');
  assert.equal(s.role.codeGuard.blockedUntil, 0, 'one miss does not arm the guard');
});
