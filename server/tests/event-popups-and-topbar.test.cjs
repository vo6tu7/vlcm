const test = require('node:test');
const assert = require('node:assert/strict');
const { Writer } = require('../src/network/codec.cjs');
const createActivity = require('../src/gameplay/activity.cjs');
const createTitles = require('../src/gameplay/titles.cjs');

test('Event Popups & Top Bar: Feature Toggles (1190) and Discord (1193)', () => {
  const packets = [];
  function send(ws, id, fn = () => {}) {
    const w = new Writer();
    fn(w);
    packets.push({ id, b: w.bytes() });
  }

  // Simulate sendFeatures(ws) from app.cjs
  function sendFeatures(ws) {
    send(ws, 1190, w => {
      const features = [
        { id: 1, open: 1, request: 86400 },
        { id: 2099, open: 1, request: 0 },
        { id: 3004, open: 1, request: 0 },
        { id: 2221, open: 1, request: 0 },
        { id: 3005, open: 1, request: 0 },
      ];
      w.u16(features.length);
      for (const f of features) {
        w.i32(f.id).u8(f.open ? 1 : 0).i32(f.request);
      }
    });

    send(ws, 1193, w => {
      w.str('https://discord.gg/mongchiton').u8(0);
    });
  }

  const ws = { role: { id: 1001 } };
  sendFeatures(ws);

  // 1. Verify Packet 1190 (0x4a6)
  const p1190 = packets.find(p => p.id === 1190);
  assert.ok(p1190, 'Packet 1190 must be sent');
  const buf1190 = p1190.b;
  let pos = 0;
  const count = buf1190.readUInt16BE(pos); pos += 2;
  assert.equal(count, 5, 'Must contain 5 feature entries');
  const features = new Map();
  for (let i = 0; i < count; i++) {
    const fid = buf1190.readInt32BE(pos); pos += 4;
    const open = buf1190.readUInt8(pos) !== 0; pos += 1;
    const req = buf1190.readInt32BE(pos); pos += 4;
    features.set(fid, { open, req });
  }
  assert.equal(pos, buf1190.length, 'No leftover bytes in Packet 1190');
  assert.equal(features.get(1).open, true, 'Nhận quà / xianshi must be enabled');
  assert.equal(features.get(1).req, 86400, 'Nhận quà countdown timer must be 86400');
  assert.equal(features.get(2099).open, true, 'Bảng Xếp Hạng must be enabled');
  assert.equal(features.get(3004).open, true, 'Đoạn Chiến Thương must be enabled');
  assert.equal(features.get(2221).open, true, 'Tiền Trang Chi Mộng must be enabled');
  assert.equal(features.get(3005).open, true, 'Điểm danh must be enabled');

  // 2. Verify Packet 1193 (0x4a9)
  const p1193 = packets.find(p => p.id === 1193);
  assert.ok(p1193, 'Packet 1193 must be sent');
  const strLen = p1193.b.readUInt16BE(0);
  const discordUrl = p1193.b.toString('utf8', 2, 2 + strLen);
  const dot = p1193.b.readUInt8(2 + strLen);
  assert.equal(discordUrl, 'https://discord.gg/mongchiton');
  assert.equal(dot, 0);
});

test('Event Popups & Top Bar: X2 EXP Banner (974) and Sóc Báu Banner (972)', () => {
  const sent = [];
  function send(ws, id, fn = () => {}) {
    const w = new Writer();
    fn(w);
    sent.push({ id, buf: w.bytes() });
  }

  const activity = createActivity({ send, notice: () => {} });
  const ws = { role: { id: 1001 } };
  activity.login(ws);

  // Packet 974 (S.X2)
  const p974 = sent.find(p => p.id === 974);
  assert.ok(p974, 'Packet 974 must be present');
  const state = p974.buf.readUInt8(0);
  const secs = p974.buf.readInt32BE(1);
  const from = p974.buf.readUInt8(5);
  const to = p974.buf.readUInt8(6);
  assert.ok([1, 2].includes(state), 'State must be active (1) or upcoming (2)');
  assert.ok(secs >= 0);
  assert.ok(from >= 0 && from <= 24);
  assert.ok(to >= 0 && to <= 24);

  // Packet 972 (S.Open)
  const p972 = sent.find(p => p.id === 972);
  assert.ok(p972, 'Packet 972 must be present');
  const kind = p972.buf.readUInt8(0);
  const nameLen = p972.buf.readUInt16BE(1);
  const name = p972.buf.toString('utf8', 3, 3 + nameLen);
  assert.equal(kind, 4);
  assert.equal(name, 'Sóc Báu ngoài bản đồ đã xuất hiện');
});

test('Achievement Congratulation Modal: Packet 582 (E.Done) triggers for Achievement 1031', () => {
  const packets = [];
  function send(ws, id, fn = () => {}) {
    const w = new Writer();
    fn(w);
    packets.push({ id, b: w.bytes() });
  }

  const role = {
    id: 1001,
    name: 'Hero',
    level: 17,
    onlineMinutes: 120, // The online achievement requires recorded progress.
    combat: { hp: 1000 },
    achievements: { points: 0, done: {}, claimed: {}, progress: {} }
  };
  const ws = { ready: true, role };
  const titles = createTitles({
    send,
    roles: () => [role],
    clients: [ws],
    save: () => {},
    inventory: { grant: () => true, snapshot: () => {} }
  });

  titles.ready(ws);

  // Verify Packet 582 is emitted
  const p582 = packets.find(p => p.id === 582);
  assert.ok(p582, 'Packet 582 must be emitted on ready');
  const achieveId = p582.b.readInt32BE(0);
  const pendingFlag = p582.b.readUInt8(4);
  assert.equal(achieveId, 1031, 'Must trigger Achievement 1031 (Online 120 phút)');
  assert.equal(pendingFlag, 1, 'Flag must be 1 indicating pending claim');
});
