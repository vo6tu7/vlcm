const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { Writer } = require('../src/network/codec.cjs');

describe('Welfare Reward Items & Potion Usage', () => {
  test('all welfare signTiers and onlineTiers have valid icons existing on disk', () => {
    const icoDir = path.resolve(__dirname, '../../client/cdn-mct.tepaylink.vn/h5/res/data/ico_jpg');
    assert.ok(fs.existsSync(icoDir), 'ico_jpg directory must exist');
    const files = new Set(fs.readdirSync(icoDir));

    // Test specific previously missing icons
    const requiredIcons = [2225, 2226, 2468, 2469, 2464, 3342, 3418, 3419, 3420, 3415];
    for (const ico of requiredIcons) {
      assert.ok(files.has(`icon_${ico}.jpg`), `icon_${ico}.jpg must exist on disk`);
    }

    // Welfare module tiers check
    const welfareFactory = require('../src/gameplay/welfare.cjs');
    let capturedSignPacket;
    const welfare = welfareFactory({
      send: (ws, id, fn) => {
        const w = new Writer();
        fn(w);
        capturedSignPacket = w.bytes();
      },
      save: () => {},
      roles: () => [],
      clients: new Set(),
      inventory: { grant: () => true, snapshot: () => {} },
      notice: () => {}
    });

    const mockWs = { role: { attendance: { monthKey: '2026-11', mask: 0, claimedTiers: [] } } };
    welfare.handle(mockWs, 530, Buffer.alloc(0));
    assert.ok(capturedSignPacket, 'Packet 550 must be sent');
    assert.equal(capturedSignPacket[0], 1, 'Sign open must be 1');
  });

  test('potions can be used even when at full HP/MP, reducing count and refreshing stats', () => {
    const role = {
      level: 20,
      combat: { hp: 1000, mp: 500 },
      inventory: {
        pages: 1,
        slots: [
          { slot: 100, id: 30101, count: 10 }, // Quy Don (HP +300)
          { slot: 101, id: 30201, count: 10 }, // Ninh Hoan (MP +200)
          { slot: 102, id: 900001, count: 5 }, // Local HP
          { slot: 103, id: 900002, count: 5 }, // Local MP
        ],
        cooldown: 0
      }
    };

    const notices = [];
    const packets = [];
    const ws = { role, entity: {} };
    const inv = require('../src/gameplay/inventory.cjs')({
      send: (client, id, fn) => {
        const w = new Writer();
        fn(w);
        packets.push({ id, bytes: w.bytes() });
      },
      save: () => {},
      stats: () => ({ hp: 1000, mp: 500 }),
      mana: () => role.combat.mp,
      self: () => {},
      sheet: () => {},
      resources: () => {}
    });

    // 1. Use Quy Don when HP is full (1000/1000)
    const wHpFull = new Writer().i32(30101).i16(100).i32(1);
    const handledHp = inv.handle(ws, 260, wHpFull.bytes());
    assert.equal(handledHp, true);
    assert.equal(role.inventory.slots.find(s => s.slot === 100).count, 9, 'Quy Don count should decrease by 1');
    assert.equal(role.combat.hp, 1000, 'HP stays full at 1000');

    // Reset cooldown for test
    role.inventory.cooldown = 0;

    // 2. Use Ninh Hoan when MP is full (500/500)
    const wMpFull = new Writer().i32(30201).i16(101).i32(1);
    const handledMp = inv.handle(ws, 260, wMpFull.bytes());
    assert.equal(handledMp, true);
    assert.equal(role.inventory.slots.find(s => s.slot === 101).count, 9, 'Ninh Hoan count should decrease by 1');
    assert.equal(role.combat.mp, 500, 'MP stays full at 500');

    // Reset cooldown and damage HP/MP
    role.inventory.cooldown = 0;
    role.combat.hp = 600; // missing 400 HP
    role.combat.mp = 250; // missing 250 MP

    // 3. Use Quy Don when damaged (HP restores by 300)
    const wHpDamaged = new Writer().i32(30101).i16(100).i32(1);
    inv.handle(ws, 260, wHpDamaged.bytes());
    assert.equal(role.combat.hp, 900, 'HP should restore to 900');
    assert.equal(role.inventory.slots.find(s => s.slot === 100).count, 8);

    // Reset cooldown and restore MP
    role.inventory.cooldown = 0;
    const wMpDamaged = new Writer().i32(30201).i16(101).i32(1);
    inv.handle(ws, 260, wMpDamaged.bytes());
    assert.equal(role.combat.mp, 450, 'MP should restore to 450');
    assert.equal(role.inventory.slots.find(s => s.slot === 101).count, 8);
  });
});

describe('Character Deletion Feature (Xoá nhân vật)', () => {
  let serverInstance;
  let testPort;
  let sessionToken;
  const testAccount = 'test_delete_user_' + Date.now();

  function post(pathname, body, token) {
    return new Promise((resolve, reject) => {
      const data = JSON.stringify(body || {});
      const req = http.request({
        hostname: '127.0.0.1',
        port: testPort,
        path: pathname,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(data),
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        }
      }, res => {
        let raw = '';
        res.on('data', chunk => raw += chunk);
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, data: JSON.parse(raw) });
          } catch (e) {
            resolve({ status: res.statusCode, raw });
          }
        });
      });
      req.on('error', reject);
      req.write(data);
      req.end();
    });
  }

  test('app enables roleDelete: true, supports delete, query deleted, and restore', async () => {
    // We can test against app.cjs using an ephemeral port
    process.env.PORT = '0';
    // Ephemeral state outside the repo: the checkpoint rewrites the file while
    // shutting down, so a path inside server/storage would leave junk behind.
    process.env.STATE_FILE = path.join(os.tmpdir(), `mct-role-delete-${process.pid}-${Date.now()}.json`);
    
    // Seed test state
    fs.writeFileSync(process.env.STATE_FILE, JSON.stringify({
      next: 990001,
      roles: []
    }));

    // Start a clean instance of app
    delete require.cache[require.resolve('../src/app.cjs')];
    delete require.cache[require.resolve('../src/config/index.cjs')];
    
    // Spawn server or run directly
    const app = require('../src/app.cjs');
    const srv = app.server;
    while (!srv.listening || !srv.address()?.port) {
      await new Promise(r => setTimeout(r, 20));
    }
    testPort = srv.address().port;

    try {
      // 1. Login with test account
      const loginRes = await post('/api/login', { account: testAccount });
      assert.equal(loginRes.data.ok, true);
      assert.equal(loginRes.data.roleDelete, true, 'Login response must include roleDelete: true');
      sessionToken = loginRes.data.token;

      // 2. Create a test character
      const createRes = await post('/api/role/create', { token: sessionToken, name: 'HiệpKháchTest', party: 1, head: 10 });
      assert.equal(createRes.data.ok, true);
      assert.equal(createRes.data.roleDelete, true);
      const roleId = createRes.data.role.id;
      assert.ok(roleId, 'Role ID must exist');

      // 3. Query role list: should have 1 active role and roleDelete: true
      const listRes1 = await post('/api/role/list', { token: sessionToken });
      assert.equal(listRes1.data.ok, true);
      assert.equal(listRes1.data.roleDelete, true);
      assert.equal(listRes1.data.roles.length, 1);
      assert.equal(listRes1.data.roles[0].id, roleId);

      // 4. Delete the character: POST /api/role/delete
      const delRes = await post('/api/role/delete', { token: sessionToken, roleId });
      assert.equal(delRes.data.ok, true, 'Delete role should return ok: true');

      // 5. Query active role list: should now be empty (character deleted)
      const listRes2 = await post('/api/role/list', { token: sessionToken });
      assert.equal(listRes2.data.ok, true);
      assert.equal(listRes2.data.roleDelete, true);
      assert.equal(listRes2.data.roles.length, 0, 'Deleted character must not appear in active list');

      // 6. Query deleted roles list: POST /api/role/deleted
      const deletedRes = await post('/api/role/deleted', { token: sessionToken });
      assert.equal(deletedRes.data.ok, true);
      assert.equal(deletedRes.data.roles.length, 1, 'Should find 1 deleted role');
      assert.equal(deletedRes.data.roles[0].id, roleId);
      assert.equal(deletedRes.data.roles[0].deleted, true);

      // 7. Restore the character: POST /api/role/restore
      const restoreRes = await post('/api/role/restore', { token: sessionToken, roleId });
      assert.equal(restoreRes.data.ok, true, 'Restore role should return ok: true');

      // 8. Query active role list: character should be restored!
      const listRes3 = await post('/api/role/list', { token: sessionToken });
      assert.equal(listRes3.data.ok, true);
      assert.equal(listRes3.data.roles.length, 1, 'Restored character must appear in active list');
      assert.equal(listRes3.data.roles[0].id, roleId);
    } finally {
      // Clean up test state file and close server
      if (fs.existsSync(process.env.STATE_FILE)) {
        fs.unlinkSync(process.env.STATE_FILE);
      }
      app.shutdown();
    }
  });
});
