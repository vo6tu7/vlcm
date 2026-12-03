const test = require('node:test');
const assert = require('node:assert');

const createGiftSystem = require('../src/gameplay/gift.cjs');
const createPowerSystem = require('../src/gameplay/power.cjs');
const createWelfareSystem = require('../src/gameplay/welfare.cjs');

test('Gift System: Packet 1240 sends Packet 1260 event list and 1265 dots', () => {
  const sent = [];
  const send = (ws, id, fn) => {
    const buffers = [];
    const w = {
      i32: (n) => { const b = Buffer.alloc(4); b.writeInt32BE(n); buffers.push(b); return w; },
      u16: (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); buffers.push(b); return w; },
      u8: (n) => { const b = Buffer.alloc(1); b.writeUInt8(n); buffers.push(b); return w; },
      f64: (n) => { const b = Buffer.alloc(8); b.writeDoubleBE(n); buffers.push(b); return w; },
      str: (s) => {
        const strBuf = Buffer.from(s, 'utf8');
        const lenBuf = Buffer.alloc(2);
        lenBuf.writeUInt16BE(strBuf.length);
        buffers.push(lenBuf, strBuf);
        return w;
      }
    };
    fn(w);
    sent.push({ id, buf: Buffer.concat(buffers) });
  };

  const ws = {
    role: { id: 1001, name: 'OGC', level: 25, claimedGifts: {} }
  };

  const gift = createGiftSystem({
    send,
    save: () => {},
    inventory: { grant: () => true, snapshot: () => {} },
    notice: () => {},
  });

  // Query tab 1 (Packet 1240)
  const reqBuf = Buffer.alloc(4);
  reqBuf.writeInt32BE(1);
  const handled = gift.handle(ws, 1240, reqBuf);
  assert.strictEqual(handled, true);

  // Expect Packet 1260 and 1265
  const p1260 = sent.find(p => p.id === 1260);
  assert.ok(p1260, 'Should send Packet 1260');
  const p1265 = sent.find(p => p.id === 1265);
  assert.ok(p1265, 'Should send Packet 1265');
});

test('Gift System: Packet 1241 returns event details and Packet 1242 claims reward', () => {
  const sent = [];
  const granted = [];
  const notices = [];
  const send = (ws, id, fn) => {
    const buffers = [];
    const w = {
      i32: (n) => { const b = Buffer.alloc(4); b.writeInt32BE(n); buffers.push(b); return w; },
      u16: (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); buffers.push(b); return w; },
      u8: (n) => { const b = Buffer.alloc(1); b.writeUInt8(n); buffers.push(b); return w; },
      f64: (n) => { const b = Buffer.alloc(8); b.writeDoubleBE(n); buffers.push(b); return w; },
      str: (s) => {
        const strBuf = Buffer.from(s, 'utf8');
        const lenBuf = Buffer.alloc(2);
        lenBuf.writeUInt16BE(strBuf.length);
        buffers.push(lenBuf, strBuf);
        return w;
      }
    };
    fn(w);
    sent.push({ id, buf: Buffer.concat(buffers) });
  };

  const ws = {
    role: { id: 1001, name: 'OGC', level: 20, claimedGifts: {} }
  };

  const gift = createGiftSystem({
    send,
    save: () => {},
    inventory: {
      grant: (r, id, count) => { granted.push({ id, count }); return true; },
      snapshot: () => {}
    },
    notice: (ws, msg) => notices.push(msg)
  });

  // Query event 1 (Quà Thăng Cấp) -> Packet 1241
  const reqInfo = Buffer.alloc(4);
  reqInfo.writeInt32BE(1);
  gift.handle(ws, 1241, reqInfo);
  const p1261 = sent.find(p => p.id === 1261);
  assert.ok(p1261, 'Should send Packet 1261');

  // Claim content 101 (reqLevel 10 <= 20) -> Packet 1242
  const reqClaim = Buffer.alloc(8);
  reqClaim.writeInt32BE(1, 0); // eventId
  reqClaim.writeInt32BE(101, 4); // contentId
  gift.handle(ws, 1242, reqClaim);

  assert.ok(ws.role.claimedGifts[101], 'Should be marked as claimed');
  assert.ok(granted.length >= 3, 'Should grant items');
  assert.ok(notices.includes('Nhận thưởng thành công!'), 'Should notify success');

  // Duplicate claim should be rejected
  notices.length = 0;
  gift.handle(ws, 1242, reqClaim);
  assert.strictEqual(notices[0], 'Phần thưởng này đã được nhận rồi!');
});

test('Welfare / Giftcode: Packet 541 redeems code, grants items and sends 555 & 556', () => {
  const sent = [];
  const granted = [];
  const notices = [];
  const send = (ws, id, fn) => {
    const buffers = [];
    const w = {
      i32: (n) => { const b = Buffer.alloc(4); b.writeInt32BE(n); buffers.push(b); return w; },
      u16: (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); buffers.push(b); return w; },
      u8: (n) => { const b = Buffer.alloc(1); b.writeUInt8(n); buffers.push(b); return w; },
      u32: (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); buffers.push(b); return w; },
      f64: (n) => { const b = Buffer.alloc(8); b.writeDoubleBE(n); buffers.push(b); return w; },
      str: (s) => {
        const strBuf = Buffer.from(s, 'utf8');
        const lenBuf = Buffer.alloc(2);
        lenBuf.writeUInt16BE(strBuf.length);
        buffers.push(lenBuf, strBuf);
        return w;
      }
    };
    fn(w);
    sent.push({ id, buf: Buffer.concat(buffers) });
  };

  const ws = {
    role: { id: 1001, name: 'OGC', copper: 5000, wallet: { gold: 100, locked: 0 }, redeemedCodes: {} }
  };

  const welfare = createWelfareSystem({
    send,
    save: () => {},
    roles: () => [ws.role],
    clients: [ws],
    inventory: {
      grant: (r, id, count) => { granted.push({ id, count }); return true; },
      snapshot: () => {}
    },
    notice: (ws, msg) => notices.push(msg)
  });

  // Redeem TANTHU
  const code = 'TANTHU';
  const codeBuf = Buffer.from(code, 'utf8');
  const pktBuf = Buffer.alloc(2 + codeBuf.length + 4);
  pktBuf.writeUInt16BE(codeBuf.length, 0);
  codeBuf.copy(pktBuf, 2);
  pktBuf.writeInt32BE(1, 2 + codeBuf.length); // type

  const handled = welfare.handle(ws, 541, pktBuf);
  assert.strictEqual(handled, true);

  assert.ok(ws.role.redeemedCodes['TANTHU'], 'Should record redemption');
  assert.ok(ws.role.copper >= 105000, 'Should add copper');
  assert.ok(granted.length >= 4, 'Should grant gift items');

  const p555 = sent.find(p => p.id === 555);
  assert.ok(p555, 'Should send Packet 555 (Code)');
  const p556 = sent.find(p => p.id === 556);
  assert.ok(p556, 'Should send Packet 556 (CodeDone)');

  // Duplicate redemption should fail
  notices.length = 0;
  welfare.handle(ws, 541, pktBuf);
  assert.strictEqual(notices[0], 'Mã Giftcode này đã được sử dụng!');
});

test('Combat Power System: married role serializes spouse name without disconnecting', () => {
  const { Writer } = require('../src/network/codec.cjs');
  const role = { id: 100001, name: 'Lang', level: 30, spouse: { id: 100002, name: 'Nuong', marriedAt: 1 } };
  const packets = [];
  const power = createPowerSystem({ roles: () => [role], send: (_, id, build) => {
    const w = new Writer(); build(w); packets.push({ id, body: w.bytes() });
  } });
  assert.equal(power.handle({ role }, 1980, Buffer.alloc(0)), true);
  assert.equal(packets[0].id, 1990);
  const body = packets[0].body, nameLength = body.readUInt16BE(6);
  const offset = 8 + nameLength + 2 + 1;
  const spouseLength = body.readUInt16BE(offset);
  assert.equal(body.toString('utf8', offset + 2, offset + 2 + spouseLength), 'Nuong');
});

test('Combat Power System: Packet 1980 queries power and returns Packet 1990', () => {
  const sent = [];
  const send = (ws, id, fn) => {
    const buffers = [];
    const w = {
      i32: (n) => { const b = Buffer.alloc(4); b.writeInt32BE(n); buffers.push(b); return w; },
      u16: (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); buffers.push(b); return w; },
      u8: (n) => { const b = Buffer.alloc(1); b.writeUInt8(n); buffers.push(b); return w; },
      f64: (n) => { const b = Buffer.alloc(8); b.writeDoubleBE(n); buffers.push(b); return w; },
      str: (s) => {
        const strBuf = Buffer.from(s, 'utf8');
        const lenBuf = Buffer.alloc(2);
        lenBuf.writeUInt16BE(strBuf.length);
        buffers.push(lenBuf, strBuf);
        return w;
      }
    };
    fn(w);
    sent.push({ id, buf: Buffer.concat(buffers) });
  };

  const ws = {
    role: {
      id: 1001,
      name: 'OGC',
      level: 28,
      faction: 1,
      points: [10, 5, 5, 20],
      known: { 50000: { level: 5 }, 50001: { level: 3 } },
      meridians: [{ level: 2 }, { level: 1 }],
      mounts: { level: 2, rank: 1, tier: 1, skills: [1] },
      inventory: {
        slots: [
          { slot: 1, count: 1, id: 10001, level: 10, star: 3, attrs: [1, 2] }
        ]
      }
    }
  };

  const power = createPowerSystem({
    send,
    roles: () => [ws.role]
  });

  const reqBuf = Buffer.alloc(5);
  reqBuf.writeInt32BE(1001, 0);
  reqBuf.writeUInt8(0, 4);

  const handled = power.handle(ws, 1980, reqBuf);
  assert.strictEqual(handled, true);

  const p1990 = sent.find(p => p.id === 1990);
  assert.ok(p1990, 'Should send Packet 1990');

  // Verify power calculation
  const p = power.calculatePower(ws.role);
  assert.ok(p.total > 500, 'Combat power should be calculated and > 500');
  assert.ok(p.pact_LvNum > 0, 'Level power > 0');
  assert.ok(p.skillActNum > 0, 'Skill power > 0');
  assert.ok(p.mount_LvNum > 0, 'Mount power > 0');
  assert.ok(p.equip_LvNum > 0, 'Equip power > 0');
});
