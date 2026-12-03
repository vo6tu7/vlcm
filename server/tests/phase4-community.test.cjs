const { test } = require('node:test');
const assert = require('node:assert/strict');
const { World } = require('../src/world/world.cjs');
const { Writer } = require('../src/network/codec.cjs');

function setupTestGame() {
  const packets = [];
  const world = new World({ enter: () => {}, leave: () => {} });
  const scenes = new Map([
    [20001, { id: 20001, name: 'Vô Ưu Thôn', w: 100, h: 100, npcs: [{ x: 50, y: 50 }] }],
    [20002, { id: 20002, name: 'Tương Dương', w: 100, h: 100, npcs: [{ x: 59, y: 67 }] }],
    [20198, { id: 20198, name: 'Xích Doanh (Phó bản)', w: 100, h: 100, npcs: [{ x: 30, y: 30 }] }],
    [20201, { id: 20201, name: 'Thủy Lao (Phó bản)', w: 100, h: 100, npcs: [{ x: 40, y: 40 }] }],
  ]);

  const wsA = {
    ready: true,
    readyState: 1,
    role: {
      id: 100001,
      name: 'LệnhHồXung',
      party: 1,
      head: 10,
      level: 30,
      exp: 0,
      scene: 20001,
      x: 90,
      y: 94,
      copper: 50000,
      wallet: { gold: 100 },
      known: { 50000: { level: 1 } },
      combat: { hp: 2000, mp: 1000, cooldowns: {}, castUntil: 0, buffs: {} },
      inventory: { pages: 2, slots: [] }
    }
  };

  const wsB = {
    ready: true,
    readyState: 1,
    role: {
      id: 100002,
      name: 'NhậmDoanhDoanh',
      party: 1,
      head: 11,
      level: 30,
      exp: 0,
      scene: 20001,
      x: 91,
      y: 94,
      copper: 10000,
      wallet: { gold: 50 },
      known: { 50000: { level: 1 } },
      combat: { hp: 1800, mp: 1000, cooldowns: {}, castUntil: 0, buffs: {} },
      inventory: { pages: 2, slots: [] }
    }
  };

  const clients = new Set([wsA, wsB]);
  const rolesList = [wsA.role, wsB.role];

  let transferCalls = [];
  const transfer = (ws, targetScene) => {
    transferCalls.push({ ws, targetScene });
    ws.role.scene = targetScene;
    return true;
  };

  const game = require('../src/gameplay/gameplay.cjs')({
    send: (peer, id, fn) => {
      const w = new Writer();
      fn(w);
      packets.push({ peer, id, b: w.bytes() });
    },
    save: () => {},
    world,
    clients,
    roles: () => rolesList,
    scenes,
    transfer
  });

  game.init(wsA.role);
  game.init(wsB.role);
  wsA.entity = { id: wsA.role.id, scene: 20001, x: 90, y: 94, peer: wsA };
  wsB.entity = { id: wsB.role.id, scene: 20001, x: 91, y: 94, peer: wsB };
  world.add(wsA.entity);
  world.add(wsB.entity);

  return { game, wsA, wsB, clients, world, packets, rolesList, transferCalls };
}

test('Mail system: send, notify, list, read, claim attachments, and delete', () => {
  const { game, wsA, wsB, packets } = setupTestGame();
  try {
    // 1. Send mail with item and copper
    packets.length = 0;
    const mail = game.mail.sendMail(wsA.role.id, {
      title: 'Quà Bồi Dưỡng Tân Thủ',
      sender: 'Hệ Thống',
      content: 'Chào mừng gia nhập giang hồ!',
      items: [{ id: 30101, count: 5 }],
      copper: 2000,
      gold: 10
    });

    assert.ok(mail, 'Mail created');
    assert.equal(wsA.role.mailbox.length, 1);
    assert.ok(packets.some(p => p.peer === wsA && p.id === 112), 'Notice received for new mail');

    // 2. List mails
    const list = game.mail.list(wsA);
    assert.equal(list.length, 1);
    assert.equal(list[0].title, 'Quà Bồi Dưỡng Tân Thủ');
    assert.equal(list[0].hasAttachments, true);
    assert.equal(list[0].read, false);

    // 3. Read mail
    const readMail = game.mail.read(wsA, mail.id);
    assert.equal(readMail.read, true);

    // 4. Claim mail attachments
    const copperBefore = wsA.role.copper;
    const goldBefore = wsA.role.wallet.gold;
    const res = game.mail.claim(wsA, mail.id);
    assert.equal(res.success, true);
    assert.equal(wsA.role.copper, copperBefore + 2000, 'Copper added');
    assert.equal(wsA.role.wallet.gold, goldBefore + 10, 'Gold added');
    assert.ok(wsA.role.inventory.slots.some(it => it.id === 30101 && it.count === 5), 'Item 30101 granted');

    // Duplicate claim rejected
    const dupRes = game.mail.claim(wsA, mail.id);
    assert.equal(dupRes.success, false, 'Cannot claim twice');

    // 5. Delete mail
    const delRes = game.mail.deleteMail(wsA, mail.id);
    assert.equal(delRes, true);
    assert.equal(wsA.role.mailbox.length, 0);

    // 6. Broadcast system mail to all players
    const count = game.mail.broadcastSystemMail({
      title: 'Quà Bảo Trì Định Kỳ',
      content: 'Server cập nhật thành công.',
      copper: 5000
    });
    assert.equal(count, 2, 'Sent to both online/registered roles');
    assert.equal(wsA.role.mailbox.length, 1);
    assert.equal(wsB.role.mailbox.length, 1);
  } finally {
    game.effects.close();
    game.jump.close();
  }
});

test('Direct trade system: request, accept, offer, lock, atomic swap, and cancel', async () => {
  const { game, wsA, wsB } = setupTestGame();
  try {
    // Give item to wsA
    game.inventory.grant(wsA.role, 30101, 10, { bind: false });
    const itA = wsA.role.inventory.slots.find(it => it.id === 30101);
    assert.ok(itA, 'wsA has item 30101');

    // Give item to wsB
    game.inventory.grant(wsB.role, 30201, 5, { bind: false });
    const itB = wsB.role.inventory.slots.find(it => it.id === 30201);
    assert.ok(itB, 'wsB has item 30201');

    // 1. Request trade
    const req = game.trade.request(wsA, wsB.role.id);
    assert.equal(req.ok, true);

    // Cannot trade with self
    assert.equal(game.trade.request(wsA, wsA.role.id).ok, false);

    // 2. Accept trade
    const acc = game.trade.accept(wsB, wsA.role.id);
    assert.equal(acc.ok, true);
    assert.ok(game.trade.getSession(wsA));

    // 3. Offers
    // A offers 5x 30101 and 1000 copper
    const offA = game.trade.offer(wsA, { copper: 1000, items: [{ slot: itA.slot, count: 5 }] });
    assert.equal(offA.ok, true);

    // B offers 3x 30201 and 500 copper
    const offB = game.trade.offer(wsB, { copper: 500, items: [{ slot: itB.slot, count: 3 }] });
    assert.equal(offB.ok, true);

    // 4. Lock
    assert.equal(game.trade.lock(wsA).ok, true);
    assert.equal(game.trade.lock(wsB).ok, true);

    // 5. Confirm and Atomic Swap
    const copperA_before = wsA.role.copper;
    const copperB_before = wsB.role.copper;

    assert.equal((await game.trade.confirm(wsA)).completed, false, 'Waiting for other party');
    const swap = await game.trade.confirm(wsB);
    assert.equal(swap.completed, true, 'Swap completed successfully');

    // Check copper balance after swap: A net -1000 + 500 = -500; B net -500 + 1000 = +500
    assert.equal(wsA.role.copper, copperA_before - 500);
    assert.equal(wsB.role.copper, copperB_before + 500);

    // Check item balance: A has 5x 30101 and 3x 30201
    assert.equal(wsA.role.inventory.slots.find(it => it.id === 30101).count, 5);
    assert.equal(wsA.role.inventory.slots.find(it => it.id === 30201).count, 3);
    // B has 5x 30101 and 2x 30201
    assert.equal(wsB.role.inventory.slots.find(it => it.id === 30101).count, 5);
    assert.equal(wsB.role.inventory.slots.find(it => it.id === 30201).count, 2);

    // Session ended
    assert.equal(game.trade.getSession(wsA), null);

    // 6. Test cancellation
    game.trade.request(wsA, wsB.role.id);
    game.trade.accept(wsB, wsA.role.id);
    assert.ok(game.trade.getSession(wsA));
    game.trade.cancel(wsA);
    assert.equal(game.trade.getSession(wsA), null, 'Trade session canceled cleanly');
  } finally {
    game.trade.close();
    game.effects.close();
    game.jump.close();
  }
});

test('Instance system: level requirement, daily limits, enter instance scene and complete rewards', () => {
  const { game, wsA, transferCalls } = setupTestGame();
  try {
    // 1. List instances
    const list = game.instance.list(wsA);
    assert.equal(list.length, 5, '5 canonical instances available');

    // 2. Level requirement check: Tàng Kinh Các requires level 60 (wsA is level 30)
    const tkcRes = game.instance.enter(wsA, 13);
    assert.equal(tkcRes.ok, false);
    assert.ok(tkcRes.msg.includes('Cấp độ chưa đủ'));

    // 3. Enter eligible instance: Liên Trảm (id 1, requires level 15)
    transferCalls.length = 0;
    const enterRes = game.instance.enter(wsA, 1);
    assert.equal(enterRes.ok, true);
    assert.equal(wsA.role.activeInstance.id, 1);
    assert.equal(wsA.role.instances.counts[1], 1);
    assert.equal(transferCalls.at(-1)?.targetScene, 20198, 'Transferred to Xích Doanh instance map');

    // 4. Complete instance
    const expBefore = wsA.role.exp;
    const copperBefore = wsA.role.copper;
    const compRes = game.instance.complete(wsA);
    assert.equal(compRes.ok, true);
    assert.equal(wsA.role.activeInstance, undefined);
    assert.ok(wsA.role.exp > expBefore, 'EXP rewarded');
    assert.ok(wsA.role.copper > copperBefore, 'Copper rewarded');
    assert.ok(wsA.role.inventory.slots.some(it => it.id === 2010), 'Chân Khí Đơn rewarded');
    assert.equal(transferCalls.at(-1)?.targetScene, 20001, 'Returned to the original scene');
    assert.deepEqual({ scene: wsA.role.scene, x: wsA.role.x, y: wsA.role.y },
      { scene: 20001, x: 90, y: 94 }, 'Returned to the original coordinates');
  } finally {
    game.effects.close();
    game.jump.close();
  }
});

test('Marriage system: propose, wedding announcement, couple skills 6001-6004, and divorce', () => {
  const { game, wsA, wsB, packets, world } = setupTestGame();
  try {
    // 1. Propose & Accept
    packets.length = 0;
    const prop = game.marriage.propose(wsA, wsB.role.id);
    assert.equal(prop.ok, true);

    const wedding = game.marriage.accept(wsB, wsA.role.id);
    assert.equal(wedding.ok, true);

    // Verify spouse relation established
    assert.equal(wsA.role.spouse.id, wsB.role.id);
    assert.equal(wsB.role.spouse.id, wsA.role.id);

    // Verify World Announcement packet 108
    const wedding108 = packets.filter(p => p.id === 108 && p.b.toString().includes('kết duyên phu thê'));
    assert.ok(wedding108.length >= 2, 'Wedding world announcement broadcasted');

    // Verify couple skills unlocked
    for (const skillId of [6001, 6002, 6003, 6004]) {
      assert.ok(wsA.role.known[skillId], `Skill ${skillId} unlocked for A`);
      assert.ok(wsB.role.known[skillId], `Skill ${skillId} unlocked for B`);
    }

    // 2. Skill 6001: Phong Vũ Đồng Chu (+30% EXP when spouse present in scene)
    assert.equal(game.marriage.isSpousePresent(wsA.role), true);

    // 3. Skill 6003: Thủ Hộ (30-min protective buff)
    const b6003 = Buffer.alloc(8);
    b6003.writeInt32BE(6003);
    b6003.writeUInt32BE(wsA.role.id, 4);
    game.handle(wsA, 200, b6003);
    assert.ok(wsA.role.combat.buffs[6003]?.until > Date.now(), 'Thủ Hộ buff active');

    // 4. Skill 6004: Hợp Bích (Teleport next to spouse)
    wsA.role.x = 10;
    wsA.role.y = 10;
    wsB.role.x = 88;
    wsB.role.y = 92;
    const b6004 = Buffer.alloc(8);
    b6004.writeInt32BE(6004);
    b6004.writeUInt32BE(wsB.role.id, 4);
    game.handle(wsA, 200, b6004);
    assert.equal(wsA.role.x, 88, 'Hợp Bích teleported A to B x');
    assert.equal(wsA.role.y, 92, 'Hợp Bích teleported A to B y');

    // 5. Divorce
    const div = game.marriage.divorce(wsA);
    assert.equal(div.ok, true);
    assert.equal(wsA.role.spouse, undefined);
    assert.equal(wsB.role.spouse, undefined);
    assert.equal(wsA.role.known[6001], undefined, 'Couple skills revoked on divorce');
  } finally {
    game.effects.close();
    game.jump.close();
  }
});
