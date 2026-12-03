const test = require('node:test');
const assert = require('node:assert/strict');
const { Writer } = require('../src/network/codec.cjs');
const inventoryFactory = require('../src/gameplay/inventory.cjs');
const welfareFactory = require('../src/gameplay/welfare.cjs');

test('Item descriptions and flags bit 0x8', async (t) => {
  const sent = [];
  const fakeWs = {
    role: { inventory: { slots: [{ slot: 100, id: 30401, count: 5 }] } }
  };
  const inv = inventoryFactory({
    send: (ws, id, fn) => {
      const w = new Writer();
      fn(w);
      sent.push({ id, buf: w.bytes() });
    },
    save: () => {},
    stats: () => ({}),
    mana: () => 100,
    self: () => {},
    sheet: () => {},
    resources: () => {}
  });

  await t.test('packet 240 sets bit 0x8 in flags for Cỏ Khô (30401) and items with description', () => {
    inv.login(fakeWs);
    const p240s = sent.filter(p => p.id === 240);
    assert.ok(p240s.length > 0, 'Must send packet 240');

    // Parse packet 240 to find item 30401
    let found30401 = null;
    for (const p of p240s) {
      let off = 0;
      const count = p.buf.readUInt16BE(off); off += 2;
      for (let i = 0; i < count; i++) {
        const id = p.buf.readInt32BE(off); off += 4;
        const kind = p.buf.readUInt8(off); off += 1;
        const limitGrade = p.buf.readUInt16BE(off); off += 2;
        const nameLen = p.buf.readUInt16BE(off); off += 2;
        const name = p.buf.toString('utf8', off, off + nameLen); off += nameLen;
        const party = p.buf.readUInt8(off); off += 1;
        const position = p.buf.readInt32BE(off); off += 4;
        off += 32; // 4 * f64 (attack, defence, crit, dodge)
        off += 4;  // attackSpeed i32
        off += 4;  // moveSpeed i32
        off += 8;  // hp f64
        off += 8;  // mp f64
        off += 4;  // sp i32
        off += 16; // 4 * i32 (icon, iconBig, model, coolingTime)
        off += 1;  // publicType u8
        off += 16; // 4 * i32 (publicTime, stack, buyPrice, salePrice)
        const flags = p.buf.readUInt8(off); off += 1;
        off += 4;  // durability i32
        off += 2;  // drugType u16
        off += 4;  // drugValue i32
        off += 28; // 7 * i32 optMax

        if (id === 30401) {
          found30401 = { id, name, flags };
        }
      }
    }

    assert.ok(found30401, 'Item 30401 must be in packet 240');
    assert.equal(found30401.name, 'Cỏ Khô');
    assert.equal(found30401.flags & 8, 8, 'Bit 0x8 must be set in flags so client requests description');
  });

  await t.test('packet 269 retrieves full Vietnamese description for Cỏ Khô (packet 249)', () => {
    sent.length = 0;
    const req = Buffer.alloc(4);
    req.writeInt32BE(30401);
    const handled = inv.handle(fakeWs, 269, req);
    assert.equal(handled, true);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].id, 249);

    const buf = sent[0].buf;
    const id = buf.readInt32BE(0);
    const strLen = buf.readUInt16BE(4);
    const desc = buf.toString('utf8', 6, 6 + strLen);

    assert.equal(id, 30401);
    assert.equal(desc, 'Cỏ mọc bên bờ suối, rất hợp khẩu vị của thú cưỡi.');
  });
});

test('Welfare & Daily Accumulation (Mỗi ngày tích lũy)', async (t) => {
  const sent = [];
  const fakeRole = {
    id: 100005,
    name: 'OGC',
    copper: 5000,
    wallet: { gold: 1000, locked: 200 },
    inventory: { pages: 1, slots: [] }
  };
  const fakeWs = { role: fakeRole };

  let saved = false;
  const notices = [];

  const welfare = welfareFactory({
    send: (ws, id, fn) => {
      const w = new Writer();
      fn(w);
      sent.push({ id, buf: w.bytes() });
    },
    save: () => { saved = true; },
    roles: () => [fakeRole],
    clients: new Set([fakeWs]),
    inventory: {
      grant: (r, id, count) => {
        r.inventory.slots.push({ id, count, slot: 100 + r.inventory.slots.length });
        return true;
      },
      snapshot: () => {}
    },
    notice: (ws, msg) => { notices.push(msg); }
  });

  await t.test('packet 530 (SignInfo) returns packet 550 (D.Sign) with calendar data', () => {
    sent.length = 0;
    const handled = welfare.handle(fakeWs, 530, Buffer.alloc(0));
    assert.equal(handled, true);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].id, 550);

    const buf = sent[0].buf;
    let off = 0;
    const open = buf.readUInt8(off++);
    const month = buf.readUInt8(off++);
    const days = buf.readUInt8(off++);
    const today = buf.readUInt8(off++);
    const firstWeekday = buf.readUInt8(off++);
    const mask = buf.readUInt32BE(off); off += 4;
    const focus = buf.readUInt8(off++);
    const tierCount = buf.readUInt8(off++);

    assert.equal(open, 1, 'Modal must be open');
    assert.ok(month >= 1 && month <= 12, 'Valid month');
    assert.ok(days >= 28 && days <= 31, 'Valid days in month');
    assert.ok(today >= 1 && today <= 31, 'Valid today');
    assert.ok(firstWeekday >= 1 && firstWeekday <= 7, 'Valid first weekday');
    assert.equal(mask, 0, 'Initial mask is 0');
    assert.equal(tierCount, 5, 'Must have 5 milestone tiers');
  });

  await t.test('packet 531 (SignCheck / Tích lũy) marks today as signed and awards daily rewards', () => {
    sent.length = 0;
    notices.length = 0;
    const oldCopper = fakeRole.copper;
    const oldLocked = fakeRole.wallet.locked;

    const handled = welfare.handle(fakeWs, 531, Buffer.alloc(0));
    assert.equal(handled, true);
    assert.ok(fakeRole.copper > oldCopper, 'Copper awarded');
    assert.ok(fakeRole.wallet.locked > oldLocked, 'Locked gold awarded');
    assert.ok(fakeRole.inventory.slots.some(it => it.id === 2010), 'Chan Khi Don awarded');
    assert.ok(notices.some(n => n.includes('Tích lũy ngày')), 'Confirmation notice sent');

    // Check packet 550 has today's bit set
    const p550 = sent.find(p => p.id === 550);
    assert.ok(p550, 'Packet 550 resent');
    const today = welfareFactory.getVietnamDate().today;
    const mask = p550.buf.readUInt32BE(5);
    assert.equal((mask & (1 << today)) !== 0, true, 'Today bit must be set');
  });

  await t.test('packet 531 again on same day is rejected with notice', () => {
    notices.length = 0;
    const handled = welfare.handle(fakeWs, 531, Buffer.alloc(0));
    assert.equal(handled, true);
    assert.ok(notices.some(n => n.includes('Hôm nay bạn đã tích lũy rồi')));
  });

  await t.test('packet 532 (SignClaim / Nhận quà mốc) claims milestone when unlocked', () => {
    // Manually set mask to have 2 days signed (e.g. days 1 and 2)
    fakeRole.attendance.mask = (1 << 1) | (1 << 2);
    sent.length = 0;
    notices.length = 0;

    const claimReq = Buffer.from([2]); // claim milestone 2 days
    const handled = welfare.handle(fakeWs, 532, claimReq);
    assert.equal(handled, true);
    assert.ok(fakeRole.attendance.claimedTiers.includes(2), 'Tier 2 marked as claimed');
    assert.ok(notices.some(n => n.includes('Nhận thưởng mốc tích lũy 2 ngày thành công!')));
  });
});
