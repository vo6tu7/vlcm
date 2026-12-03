const test = require('node:test');
const assert = require('node:assert/strict');
const { Writer } = require('../src/network/codec.cjs');
const createActivity = require('../src/gameplay/activity.cjs');
const createWelfare = require('../src/gameplay/welfare.cjs');

// Client decoder c(h) for List (971):
function clientDecodeList(buf) {
  let pos = 0;
  function u8() { return buf.readUInt8(pos++); }
  function u16() { const v = buf.readUInt16BE(pos); pos += 2; return v; }
  function i16() { const v = buf.readInt16BE(pos); pos += 2; return v; }
  function i32() { const v = buf.readInt32BE(pos); pos += 4; return v; }
  function str() {
    const len = u16();
    const s = buf.toString('utf8', pos, pos + len);
    pos += len;
    return s;
  }

  let j = { tab: u8(), page: u16(), pages: u16(), rows: [] };
  for (let k = u8(); k > 0 && pos <= buf.length; k--) {
    let m = {
      id: i32(),
      activeId: u8(),
      name: str(),
      time: str(),
      type: str(),
      cond: str(),
      text: str(),
      counted: u8() !== 0,
      done: 0,
      max: 0,
      awards: [],
      btn: false,
      btnType: 0,
      npcId: 0,
      panel: 0,
      sceneId: 0,
      x: 0,
      y: 0,
      hot: false,
      open: false,
      isNew: false,
      countdown: 0
    };
    if (m.counted) {
      m.done = i32();
      m.max = i32();
    }
    for (let q = u8(); q > 0 && pos <= buf.length; q--) {
      m.awards.push(u8());
    }
    m.btn = u8() !== 0;
    if (m.btn) {
      m.btnType = u8();
      let r = i32();
      if (m.btnType === 2) {
        m.panel = r;
      } else {
        m.npcId = r;
      }
      m.sceneId = i32();
      m.x = i16();
      m.y = i16();
    }
    m.hot = u8() !== 0;
    m.open = u8() !== 0;
    m.isNew = u8() !== 0;
    m.countdown = i32();
    j.rows.push(m);
  }
  return { data: j, leftover: buf.length - pos };
}

// Client decoder d(h) for Boss (970):
function clientDecodeBoss(buf) {
  let pos = 0;
  function u8() { return buf.readUInt8(pos++); }
  function u16() { const v = buf.readUInt16BE(pos); pos += 2; return v; }
  function i16() { const v = buf.readInt16BE(pos); pos += 2; return v; }
  function i32() { const v = buf.readInt32BE(pos); pos += 4; return v; }
  function str() {
    const len = u16();
    const s = buf.toString('utf8', pos, pos + len);
    pos += len;
    return s;
  }

  let j = { next: str(), secs: i32(), rows: [] };
  for (let k = u8(); k > 0 && pos <= buf.length; k--) {
    j.rows.push({
      id: i32(),
      name: str(),
      level: u16(),
      model: i32(),
      map: str(),
      sceneId: i32(),
      x: i16(),
      y: i16(),
      percent: u8(),
      killer: str(),
      killerId: i32(),
      killerOnline: u8() !== 0,
      des: str(),
      skill: str()
    });
  }
  return { data: j, leftover: buf.length - pos };
}

// Client decoder for Active (553):
function clientDecodeActive(buf) {
  let pos = 0;
  function u8() { return buf.readUInt8(pos++); }
  function u16() { const v = buf.readUInt16BE(pos); pos += 2; return v; }
  function i32() { const v = buf.readInt32BE(pos); pos += 4; return v; }
  function str() {
    const len = u16();
    const s = buf.toString('utf8', pos, pos + len);
    pos += len;
    return s;
  }
  function item() {
    return { id: i32(), count: i32(), name: str(), icon: i32() };
  }

  let E = {
    score: i32(),
    max: i32(),
    vip: u8() === 1,
    checked: u8() === 1,
    week: u8(),
    tasks: [],
    chests: []
  };
  const taskCount = u16();
  for (let f = 0; f < taskCount; f++) {
    E.tasks.push({
      name: str(),
      tip: str(),
      done: u16(),
      max: u16(),
      score: u16()
    });
  }
  const chestCount = u8();
  for (let g = 0; g < chestCount; g++) {
    E.chests.push({
      reward: item(),
      need: i32(),
      state: u8()
    });
  }
  return { data: E, leftover: buf.length - pos };
}

// Client decoder for Online (551):
function clientDecodeOnline(buf) {
  let pos = 0;
  function u8() { return buf.readUInt8(pos++); }
  function u16() { const v = buf.readUInt16BE(pos); pos += 2; return v; }
  function i32() { const v = buf.readInt32BE(pos); pos += 4; return v; }
  function str() {
    const len = u16();
    const s = buf.toString('utf8', pos, pos + len);
    pos += len;
    return s;
  }
  function item() {
    return { id: i32(), count: i32(), name: str(), icon: i32() };
  }

  let E = {
    seconds: i32(),
    tiers: [],
    loginDays: 0,
    logins: []
  };
  const tierCount = u8();
  for (let f = 0; f < tierCount; f++) {
    const minutes = u16();
    const rwCount = u8();
    const rewards = [];
    for (let r = 0; r < rwCount; r++) rewards.push(item());
    E.tiers.push({ minutes, rewards });
  }
  E.loginDays = u8();
  const loginCount = u8();
  for (let g = 0; g < loginCount; g++) {
    const day = u8();
    const state = u8();
    const rwCount = u8();
    const rewards = [];
    for (let r = 0; r < rwCount; r++) rewards.push(item());
    E.logins.push({ day, state, rewards });
  }
  return { data: E, leftover: buf.length - pos };
}

test('Activity System: Packet 951 (List query) for Daily, Instance, and PK tabs', () => {
  const sent = [];
  const send = (ws, id, fn) => {
    const w = new Writer();
    fn(w);
    sent.push({ id, buf: w.bytes() });
  };
  const activity = createActivity({ send, notice: () => {} });
  const ws = { role: { dailyQuestsDone: 5 } };

  // Tab 1: Daily activities (exact 6 official activities)
  const req1 = Buffer.alloc(3);
  req1.writeUInt8(1, 0); // tab = 1
  req1.writeUInt16BE(1, 1); // page = 1
  assert.equal(activity.handle(ws, 951, req1), true);

  const res1 = sent.find(p => p.id === 971);
  assert.ok(res1, 'Packet 971 must be sent');
  const decoded1 = clientDecodeList(res1.buf);
  assert.equal(decoded1.leftover, 0, 'No leftover bytes in packet 971');
  assert.equal(decoded1.data.tab, 1);
  assert.equal(decoded1.data.page, 1);
  assert.equal(decoded1.data.rows.length, 6, 'Should have exactly 6 daily activities on page 1');
  
  // Verify activities:
  assert.equal(decoded1.data.rows[0].name, 'Thời gian x2 kinh nghiệm ngày');
  assert.deepEqual(decoded1.data.rows[0].awards, [3, 1]); // Chân Khí, EXP
  assert.equal(decoded1.data.rows[1].name, 'Thợ Săn Chuột');
  assert.deepEqual(decoded1.data.rows[1].awards, [2]); // Đồng
  assert.equal(decoded1.data.rows[2].name, 'BOSS đột kích');
  assert.equal(decoded1.data.rows[3].name, 'Sóc Báu');
  assert.equal(decoded1.data.rows[4].name, 'Sóc Báu Tương Dương');
  assert.equal(decoded1.data.rows[5].name, 'Tuần hoàn ngày');
  assert.equal(decoded1.data.rows[5].done, 5);
  assert.equal(decoded1.data.rows[5].max, 20);

  // Tab 2: Instance activities (exact 6 official instances)
  sent.length = 0;
  const req2 = Buffer.alloc(3);
  req2.writeUInt8(2, 0); // tab = 2
  req2.writeUInt16BE(1, 1); // page = 1
  assert.equal(activity.handle(ws, 951, req2), true);

  const res2 = sent.find(p => p.id === 971);
  assert.ok(res2);
  const decoded2 = clientDecodeList(res2.buf);
  assert.equal(decoded2.leftover, 0);
  assert.equal(decoded2.data.tab, 2);
  assert.equal(decoded2.data.rows.length, 6, 'Should have 6 instances');
  assert.equal(decoded2.data.rows[0].name, 'Khu Liên Trảm');
  assert.equal(decoded2.data.rows[0].activeId, 8);
  assert.equal(decoded2.data.rows[0].sceneId, 20002);
  assert.equal(decoded2.data.rows[0].npcId, 1656);
  assert.equal(decoded2.data.rows[1].name, 'Tháp Thiên Quan');
  assert.equal(decoded2.data.rows[1].activeId, 9);
  assert.equal(decoded2.data.rows[1].sceneId, 20002);
  assert.equal(decoded2.data.rows[1].npcId, 1656);
  assert.equal(decoded2.data.rows[2].name, 'Doanh Trại');
  assert.equal(decoded2.data.rows[2].activeId, 10);
  assert.equal(decoded2.data.rows[3].name, 'Phó Bản Phu Tử Trận');
  assert.equal(decoded2.data.rows[3].activeId, 11);
  assert.equal(decoded2.data.rows[4].name, 'Phó Bản Lưỡng Nghi');
  assert.equal(decoded2.data.rows[4].activeId, 12);
  assert.equal(decoded2.data.rows[5].name, 'Phó Bản Mê Cung Trận');
  assert.equal(decoded2.data.rows[5].activeId, 13);

  // Tab 3: PK activities (exact 4 official PK activities)
  sent.length = 0;
  const req3 = Buffer.alloc(3);
  req3.writeUInt8(3, 0); // tab = 3
  req3.writeUInt16BE(1, 1); // page = 1
  assert.equal(activity.handle(ws, 951, req3), true);

  const res3 = sent.find(p => p.id === 971);
  assert.ok(res3);
  const decoded3 = clientDecodeList(res3.buf);
  assert.equal(decoded3.leftover, 0);
  assert.equal(decoded3.data.tab, 3);
  assert.equal(decoded3.data.rows.length, 4, 'Should have 4 PK activities');
  assert.equal(decoded3.data.rows[0].name, 'Vô Địch Luận Kiếm Liên Server');
  assert.equal(decoded3.data.rows[1].name, 'Đấu Trường 3vs3');
  assert.equal(decoded3.data.rows[2].name, 'Cờ Bang Tranh Đoạt Chiến');
  assert.equal(decoded3.data.rows[3].name, 'Tương Dương Tranh Bá Chiến');
});

test('Boss System: Packet 950 (BossInfo query) returns all 15 World Bosses', () => {
  const sent = [];
  const send = (ws, id, fn) => {
    const w = new Writer();
    fn(w);
    sent.push({ id, buf: w.bytes() });
  };
  const activity = createActivity({ send, notice: () => {} });
  const ws = { role: {} };

  assert.equal(activity.handle(ws, 950, Buffer.alloc(0)), true);

  const res = sent.find(p => p.id === 970);
  assert.ok(res, 'Packet 970 must be sent');
  const decoded = clientDecodeBoss(res.buf);
  assert.equal(decoded.leftover, 0, 'No leftover bytes in packet 970');
  assert.equal(decoded.data.rows.length, 15, 'Must contain all 15 world bosses');

  // Verify first boss: Hoắc Đô
  const hd = decoded.data.rows[0];
  assert.equal(hd.id, 1);
  assert.equal(hd.name, 'Hoắc Đô');
  assert.equal(hd.level, 20);
  assert.equal(hd.map, 'Xích Đoạn');
  assert.equal(hd.killer, '');
  assert.equal(hd.killerId, 0);
  assert.equal(hd.killerOnline, false);

  // Verify boss 5: Quách Phù
  const qp = decoded.data.rows[4];
  assert.equal(qp.name, 'Quách Phù');
  assert.equal(qp.level, 45);
  assert.equal(qp.map, 'Đào Hoa U Cảnh');

  // Verify boss 13: Bạch Hổ
  const bh = decoded.data.rows[12];
  assert.equal(bh.name, 'Bạch Hổ');
  assert.equal(bh.level, 100);
  assert.equal(bh.map, 'Hang Tuyết Hổ');

  // Verify boss 15: Sơn Trang Thủ Hộ (Active, percent = 100)
  const stth = decoded.data.rows[14];
  assert.equal(stth.name, 'Sơn Trang Thủ Hộ');
  assert.equal(stth.level, 120);
  assert.equal(stth.map, 'Viên Nguyệt 3');
  assert.equal(stth.percent, 100);
});

test('Activity System: Login Packet 973 (Dots)', () => {
  const sent = [];
  const send = (ws, id, fn) => {
    const w = new Writer();
    fn(w);
    sent.push({ id, buf: w.bytes() });
  };
  const activity = createActivity({ send, notice: () => {} });
  const ws = { role: {} };

  activity.login(ws);
  const p = sent.find(x => x.id === 973);
  assert.ok(p);
  assert.equal(p.buf.readUInt8(0), 0);
});

test('Tab 4 & Tab 6: Welfare packets Active (553) and Online (551)', () => {
  const sent = [];
  const granted = [];
  const send = (ws, id, fn) => {
    const w = new Writer();
    fn(w);
    sent.push({ id, buf: w.bytes() });
  };
  const inventory = {
    grant: (r, id, count) => granted.push({ id, count }),
    snapshot: () => {}
  };
  const welfare = createWelfare({
    send,
    save: () => {},
    roles: {},
    clients: new Set(),
    inventory,
    notice: () => {}
  });

  const ws = {
    role: {
      name: 'Player',
      wallet: { gold: 1000, locked: 0 },
      attendance: { mask: (1 << 1) | (1 << 2), claimedTiers: [] }
    }
  };

  // Test Packet 536 (ActiveInfo) -> returns Packet 553
  sent.length = 0;
  assert.equal(welfare.handle(ws, 536, Buffer.alloc(0)), true);
  const resActive = sent.find(p => p.id === 553);
  assert.ok(resActive, 'Packet 553 must be sent');
  const decActive = clientDecodeActive(resActive.buf);
  assert.equal(decActive.leftover, 0, 'No leftover bytes in packet 553');
  assert.equal(decActive.data.tasks.length, 11, 'Must have exactly 11 energy tasks');
  assert.equal(decActive.data.chests.length, 4, 'Must have exactly 4 milestone chests');
  assert.equal(decActive.data.tasks[0].name, 'Báo danh ngày');
  assert.equal(decActive.data.chests[0].need, 30);
  assert.equal(decActive.data.chests[1].need, 100);
  assert.equal(decActive.data.chests[2].need, 500);
  assert.equal(decActive.data.chests[3].need, 700);

  // Test Packet 537 (ActiveCheck) -> performs attendance
  ws.role.activeChecked = false;
  assert.equal(welfare.handle(ws, 537, Buffer.alloc(0)), true);
  assert.equal(ws.role.activeChecked, true);
  assert.equal(ws.role.wallet.locked, 10);

  // Test Packet 533 (OnlineInfo) -> returns Packet 551
  sent.length = 0;
  assert.equal(welfare.handle(ws, 533, Buffer.alloc(0)), true);
  const resOnline = sent.find(p => p.id === 551);
  assert.ok(resOnline, 'Packet 551 must be sent');
  const decOnline = clientDecodeOnline(resOnline.buf);
  assert.equal(decOnline.leftover, 0, 'No leftover bytes in packet 551');
  assert.equal(decOnline.data.tiers.length, 4, 'Must have 4 online tiers (15m, 30m, 60m, 120m)');
  assert.equal(decOnline.data.logins.length, 3, 'Must have 3 consecutive login milestones (2, 4, 7 days)');
  assert.equal(decOnline.data.tiers[0].minutes, 15);
  assert.equal(decOnline.data.tiers[1].minutes, 30);
  assert.equal(decOnline.data.tiers[2].minutes, 60);
  assert.equal(decOnline.data.tiers[3].minutes, 120);

  // Test Packet 534 (LoginClaim) for 2 days
  granted.length = 0;
  const reqLogin = Buffer.alloc(4);
  reqLogin.writeInt32BE(2, 0);
  assert.equal(welfare.handle(ws, 534, reqLogin), true);
  assert.ok(granted.length > 0, 'Rewards granted for 2-day consecutive login');
  assert.ok(ws.role.onlineStats.claimedLogins.includes(2));
});

test('Activity System: Packet 974 (X2 Timer Banner) and Packet 972 (Event Open Toast Banner)', () => {
  const sent = [];
  function send(ws, id, fn = () => {}) {
    const w = new Writer();
    fn(w);
    sent.push({ id, buf: w.bytes() });
  }

  const activity = createActivity({ send, notice: () => {} });
  const ws = { role: { id: 1001, name: 'Hero' } };

  activity.login(ws);

  // 1. Packet 973 (Dots)
  const p973 = sent.find(p => p.id === 973);
  assert.ok(p973, 'Packet 973 must be sent on login');
  assert.equal(p973.buf.readUInt8(0), 0);

  // 2. Packet 974 (S.X2 countdown banner)
  const p974 = sent.find(p => p.id === 974);
  assert.ok(p974, 'Packet 974 must be sent on login');
  assert.equal(p974.buf.length, 7, 'Packet 974 wire length must be 1+4+1+1 = 7 bytes');
  const state = p974.buf.readUInt8(0);
  const secs = p974.buf.readInt32BE(1);
  const from = p974.buf.readUInt8(5);
  const to = p974.buf.readUInt8(6);
  assert.ok(state === 1 || state === 2, 'X2 state must be 1 (active) or 2 (upcoming)');
  assert.ok(secs >= 0, 'Seconds remaining must be non-negative');
  assert.ok(from >= 0 && from <= 24, 'From hour must be valid');
  assert.ok(to >= 0 && to <= 24, 'To hour must be valid');

  // 3. Packet 972 (S.Open event toast banner)
  const p972 = sent.find(p => p.id === 972);
  assert.ok(p972, 'Packet 972 must be sent on login');
  const kind = p972.buf.readUInt8(0);
  const nameLen = p972.buf.readUInt16BE(1);
  const name = p972.buf.toString('utf8', 3, 3 + nameLen);
  assert.equal(kind, 4, 'Kind 4 represents Sóc Báu event');
  assert.equal(name, 'Sóc Báu ngoài bản đồ đã xuất hiện');
});
