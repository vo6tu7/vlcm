const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const inventoryFactory = require('../src/gameplay/inventory.cjs');

test('Túi Phúc (ID 7004) usage and rewards', async (t) => {
  const sent = [];
  const notifications = [];
  const dummyWs = {
    ready: true,
    entity: { id: 1 },
    role: {
      name: 'PlayerTest',
      level: 10,
      party: 1,
      copper: 1000,
      wallet: { gold: 100, locked: 50 },
      combat: { hp: 500, mp: 300 },
      inventory: {
        pages: 2,
        slots: [
          { slot: 100, id: 7004, count: 4 }, // 4x Túi Phúc
        ],
      },
    },
    send(data) {},
  };

  const inv = inventoryFactory({
    send(ws, id, fn) {
      const parts = [];
      const w = {
        u8(v) { parts.push({ type: 'u8', val: v }); return w; },
        u16(v) { parts.push({ type: 'u16', val: v }); return w; },
        i16(v) { parts.push({ type: 'i16', val: v }); return w; },
        i32(v) { parts.push({ type: 'i32', val: v }); return w; },
        f64(v) { parts.push({ type: 'f64', val: v }); return w; },
        str(v) { parts.push({ type: 'str', val: v }); return w; },
      };
      if (fn) fn(w);
      sent.push({ id, parts });
    },
    save() {},
    self(ws) {},
    sheet(ws) {},
    stats(r) { return { hp: 1000, mp: 500, attack: 50, defence: 30 }; },
    body(ws) {},
    notice(text) { notifications.push(text); },
    mana(ws) { return 300; },
    resources(ws) {},
  });

  // Packet 260 payload for using Túi Phúc (7004) from slot 100, count 1
  const b = Buffer.alloc(10);
  b.writeInt32BE(7004, 0); // item.id
  b.writeInt16BE(100, 4);  // slot 100
  b.writeInt32BE(1, 6);    // count 1

  const handled = inv.handle(dummyWs, 260, b);
  assert.equal(handled, true, 'Packet 260 should be handled');

  // Verify Túi Phúc count decremented
  const tuiPhuc = dummyWs.role.inventory.slots.find(it => it.id === 7004);
  assert.equal(tuiPhuc.count, 3, 'Túi Phúc count should decrease by 1');

  // Verify wallet rewards
  assert.equal(dummyWs.role.wallet.locked, 550, 'Locked TPoint should increase by 500 (50 + 500)');
  assert.equal(dummyWs.role.copper, 11000, 'Copper should increase by 10,000 (1000 + 10000)');

  // Verify granted gift items in inventory slots
  const buaBeQuan = dummyWs.role.inventory.slots.find(it => it.id === 1015);
  const coKho = dummyWs.role.inventory.slots.find(it => it.id === 30401);
  const kimSangDuoc = dummyWs.role.inventory.slots.find(it => it.id === 900001);
  const noiLucDan = dummyWs.role.inventory.slots.find(it => it.id === 900002);
  const chuyLam = dummyWs.role.inventory.slots.find(it => it.id === 3004);

  assert.ok(buaBeQuan, 'Should have received Bùa Bế Quan (1015)');
  assert.equal(buaBeQuan.count, 1);

  assert.ok(coKho, 'Should have received Cỏ Khô (30401)');
  assert.equal(coKho.count, 2);

  assert.ok(kimSangDuoc, 'Should have received Kim Sang Dược (900001)');
  assert.equal(kimSangDuoc.count, 5);

  assert.ok(noiLucDan, 'Should have received Nội Lực Đan (900002)');
  assert.equal(noiLucDan.count, 5);

  assert.ok(chuyLam, 'Should have received Chùy Lam (3004)');
  assert.equal(chuyLam.count, 1);

  // Verify notification sent via packet 112
  const noticePacket = sent.find(s => s.id === 112);
  assert.ok(noticePacket, 'Packet 112 notice should be sent');
  assert.ok(noticePacket.parts.some(p => typeof p.val === 'string' && p.val.includes('Đã mở Túi Phúc')), 'Notice should announce opening Túi Phúc');
});

test('Item tooltip CSS and layout redesign verification', async (t) => {
  const css = fs.readFileSync('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/css/items.css', 'utf8');
  assert.ok(css.includes('width:275px'), 'Tooltip width should be 275px');
  assert.ok(css.includes('min-height:0!important'), 'Tooltip min-height should be 0!important to prevent artificial voids');
  assert.ok(css.includes('.it-tip-top.has-desc{min-height:56px!important}'), 'Top section min-height should be 56px, not 103px');
  assert.ok(css.includes('.it-tip-icon{position:absolute;right:10px;top:10px;width:54px;height:54px'), 'Icon should be anchored at top-right 10px, 54x54');

  const mainJs = fs.readFileSync('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/main.js', 'utf8');
  assert.equal(mainJs.includes('<=a5&&'), false, 'main.js should not have <=a5&& artificial height inflation');

  const hanhLyCss = fs.readFileSync('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/css/m/hanh-ly.css', 'utf8');
  assert.equal(hanhLyCss.includes('has-desc{min-height:103px}'), false, 'm/hanh-ly.css should not have 103px min-height');
});
