const { test } = require('node:test');
const assert = require('node:assert/strict');
const createBiguan = require('../src/gameplay/biguan.cjs');
const { Writer } = require('../src/network/codec.cjs');

test('Biguan System: Packet 740 (Open query), Packet 756 (State), Packet 744 (Claim x1 and ClaimDouble x2)', () => {
  const packets = [];
  const notices = [];
  const send = (ws, id, fn) => {
    const w = new Writer();
    fn(w);
    packets.push({ id, b: w.bytes() });
  };
  const notice = (ws, text) => notices.push(text);

  const role = {
    id: 100005,
    name: 'OGC',
    level: 17,
    exp: 0,
    zhenqi: { now: 500, max: 1000000 },
    combat: { hp: 1000, mp: 500 },
    inventory: {
      slots: [
        { slot: 100, id: 1015, count: 2 } // 2x Bùa Bế Quan
      ]
    },
    biguan: {
      startedAt: Date.now() - 3600 * 1000, // 1 hour ago
      auto: true
    }
  };

  let saved = false;
  const inventoryMock = {
    consume: (r, slot, count) => {
      const it = r.inventory.slots.find(s => s.slot === slot);
      if (it) it.count -= count;
    },
    snapshot: () => {}
  };

  let awardedExp = 0;
  const reward = (r, exp) => {
    awardedExp += exp;
    r.exp += exp;
    return 0;
  };

  const biguan = createBiguan({
    send,
    save: () => { saved = true; },
    inventory: inventoryMock,
    reward,
    self: () => {},
    sheet: () => {},
    resources: () => {},
    notice,
    stats: () => ({ hp: 1000, mp: 500 }),
    clients: [],
    world: null
  });

  const ws = { ready: true, role };

  // 1. Packet 740 with system 4 (Biguan): receives Packet 756
  packets.length = 0;
  const openPayload = new Writer().u8(4).u32(0).bytes();
  const openHandled = biguan.handle(ws, 740, openPayload);
  assert.ok(openHandled, 'Packet 740 with system 4 should be handled');

  const statePacket = packets.find(p => p.id === 756);
  assert.ok(statePacket, 'Packet 756 (BiguanState) should be sent');
  const sec = statePacket.b.readInt32BE(0);
  const exp = statePacket.b.readInt32BE(4);
  const zhenqi = statePacket.b.readInt32BE(8);

  assert.ok(sec >= 3590 && sec <= 3610, 'Sec should reflect ~1 hour');
  assert.ok(exp > 0, 'Exp should be > 0');
  assert.ok(zhenqi > 0, 'Zhenqi should be > 0');

  // Packet 740 with system 1 (Meridian): should return false (delegated to meridian module)
  const meridianPayload = new Writer().u8(1).u32(0).bytes();
  assert.equal(biguan.handle(ws, 740, meridianPayload), false, 'System 1 should not be handled by biguan');

  // 2. Packet 744: Claim x1 (normal claim)
  packets.length = 0;
  const claimPayload = Buffer.from([1]); // act = 1
  const claimHandled = biguan.handle(ws, 744, claimPayload);
  assert.ok(claimHandled, 'Packet 744 (act 1) should be handled');

  const resultPacket = packets.find(p => p.id === 758);
  assert.ok(resultPacket, 'Packet 758 (Result) should be sent');
  assert.equal(resultPacket.b.readUInt8(0), 4, 'System should be 4 (Biguan)');
  assert.equal(resultPacket.b.readUInt8(1), 1, 'Act should be 1 (Claim x1)');
  assert.equal(resultPacket.b.readUInt8(2), 1, 'Status should be 1 (OK)');
  assert.equal(resultPacket.b.readInt32BE(3), exp, 'Result exp should match');
  assert.equal(resultPacket.b.readInt32BE(7), zhenqi, 'Result zhenqi should match');

  assert.equal(role.exp, exp, 'Role exp should be awarded');
  assert.equal(role.zhenqi.now, 500 + zhenqi, 'Role zhenqi should be awarded');

  const zhenqiPacket = packets.find(p => p.id === 751);
  assert.ok(zhenqiPacket, 'Packet 751 should be sent to update Zhenqi in client');

  // 3. Immediately re-claiming (sec = 0) should be refused
  packets.length = 0;
  notices.length = 0;
  biguan.handle(ws, 744, claimPayload);
  assert.ok(notices.some(n => n.includes('quá ngắn')), 'Should notify too short');
  const failResult = packets.find(p => p.id === 758);
  assert.equal(failResult.b.readUInt8(2), 0, 'Status should be 0 (Fail)');

  // 4. Double claim (act 2) with Bùa Bế Quan (1015)
  role.biguan.startedAt = Date.now() - 7200 * 1000; // 2 hours
  packets.length = 0;
  const claimDoublePayload = Buffer.from([2]);
  biguan.handle(ws, 744, claimDoublePayload);

  const doubleResult = packets.find(p => p.id === 758);
  assert.ok(doubleResult, 'Result packet for double claim');
  assert.equal(doubleResult.b.readUInt8(1), 2, 'Act should be 2 (ClaimDouble)');
  assert.equal(doubleResult.b.readUInt8(2), 1, 'Status should be 1 (OK)');
  const item1015 = role.inventory.slots.find(s => s.id === 1015);
  assert.equal(item1015.count, 1, '1x Bùa Bế Quan should be consumed (2 -> 1)');

  // 5. Double claim when out of Bùa Bế Quan
  role.biguan.startedAt = Date.now() - 3600 * 1000;
  item1015.count = 0; // out of talisman
  packets.length = 0;
  notices.length = 0;
  biguan.handle(ws, 744, claimDoublePayload);
  assert.ok(notices.some(n => n.toLowerCase().includes('không có bùa bế quan')), 'Should notify lack of Bùa Bế Quan');
  const refuseResult = packets.find(p => p.id === 758);
  assert.equal(refuseResult.b.readUInt8(2), 2, 'Status should be 2 (Refused)');
});

test('Biguan System: 12-hour cap (43200 seconds) and BiguanTip (Packet 759)', () => {
  const packets = [];
  const send = (ws, id, fn) => {
    const w = new Writer();
    fn(w);
    packets.push({ id, b: w.bytes() });
  };

  const role = {
    id: 100005,
    name: 'OGC',
    level: 17,
    exp: 0,
    zhenqi: { now: 500, max: 1000000 },
    combat: { hp: 1000, mp: 500 },
    inventory: { slots: [] },
    biguan: {
      startedAt: Date.now() - 20 * 3600 * 1000, // 20 hours ago
      auto: true
    }
  };

  const biguan = createBiguan({
    send,
    save: () => {},
    inventory: { consume: () => {}, snapshot: () => {} },
    reward: () => 0,
    self: () => {},
    sheet: () => {},
    resources: () => {},
    notice: () => {},
    stats: () => ({ hp: 1000, mp: 500 }),
    clients: [],
    world: null
  });

  const ws = { ready: true, role };
  biguan.sendState(ws);

  const statePacket = packets.find(p => p.id === 756);
  assert.ok(statePacket);
  const sec = statePacket.b.readInt32BE(0);
  assert.equal(sec, 43200, 'Time must be capped at 43200 seconds (12 hours)');

  const tipPacket = packets.find(p => p.id === 759);
  assert.ok(tipPacket, 'Packet 759 (BiguanTip) should be sent when reaching 12h');
});
