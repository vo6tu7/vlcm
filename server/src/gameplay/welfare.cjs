// Welfare & Daily Accumulation System ("Mỗi ngày tích lũy" / Điểm danh / Phúc lợi / Năng động / Online)
// Implements client protocol D.Sign (550), D.Online (551), D.Box (552), D.Active (553), D.Benefit (554), D.Affiche (559)
// and handles client requests 530..543 (chunk-ZRPDO3P5, chunk-ZLY6HURM, chunk-MN4IK5S6).

function getVietnamDate() {
  const now = new Date(Date.now() + 7 * 3600000); // Vietnam GMT+7
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1; // 1-12
  const today = now.getUTCDate(); // 1-31
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  // Client weekday: 1 = CN (Sunday), 2 = Hai, 3 = Ba, ..., 7 = Bảy (Saturday)
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 1;
  const monthKey = `${year}-${String(month).padStart(2, '0')}`;
  return { year, month, today, daysInMonth, firstWeekday, monthKey };
}

function countBits(mask) {
  let cnt = 0;
  for (let d = 1; d <= 31; d++) {
    if (mask & (1 << d)) cnt++;
  }
  return cnt;
}

const signTiers = [
  {
    day: 2,
    rewards: [
      { id: 30101, count: 20, name: 'Quy Đơn', icon: 2469 },
      { id: 30201, count: 20, name: 'Ninh Hoàn', icon: 2468 },
      { id: 2010, count: 2, name: 'Chân Khí Đơn', icon: 2225 },
    ]
  },
  {
    day: 7,
    rewards: [
      { id: 1101, count: 1, name: 'Kinh Nghiệm Đơn (x2)', icon: 2226 },
      { id: 2010, count: 5, name: 'Chân Khí Đơn', icon: 2225 },
      { id: 30401, count: 10, name: 'Cỏ Khô', icon: 2464 },
    ]
  },
  {
    day: 14,
    rewards: [
      { id: 1101, count: 2, name: 'Kinh Nghiệm Đơn (x2)', icon: 2226 },
      { id: 2011, count: 2, name: 'Chân Khí Đơn (Trung)', icon: 2225 },
      { id: 991401, count: 1, name: 'Bùa Mở Quầy', icon: 2464 },
    ]
  },
  {
    day: 21,
    rewards: [
      { id: 1104, count: 1, name: 'Kinh Nghiệm Đơn (x5)', icon: 2226 },
      { id: 2011, count: 5, name: 'Chân Khí Đơn (Trung)', icon: 2225 },
      { id: 9150, count: 5, name: 'Đá Huyền Hoàng', icon: 2225 },
    ]
  },
  {
    day: 28,
    rewards: [
      { id: 1105, count: 1, name: 'Kinh Nghiệm Đơn (x10)', icon: 2226 },
      { id: 2012, count: 2, name: 'Chân Khí Đơn (Đại)', icon: 2225 },
      { id: 990501, count: 1, name: 'Ảo Ảnh Phù (3 ngày)', icon: 2464 },
    ]
  }
];

// Online tiers for Tab 6 (Online rewards today: 15m, 30m, 60m, 120m)
const onlineTiers = [
  { minutes: 15, rewards: [{ id: 30101, count: 5, name: 'Quy Đơn', icon: 2469 }] },
  { minutes: 30, rewards: [{ id: 30201, count: 5, name: 'Ninh Hoàn', icon: 2468 }] },
  { minutes: 60, rewards: [{ id: 2010, count: 2, name: 'Chân Khí Đơn', icon: 2225 }] },
  { minutes: 120, rewards: [{ id: 1101, count: 1, name: 'Kinh Nghiệm Đơn (x2)', icon: 2226 }] }
];

// Consecutive login tiers for Tab 6 (2 days, 4 days, 7 days)
const loginTiers = [
  {
    day: 2,
    rewards: [
      { id: 30501, count: 1, name: 'Tượng Vàng', icon: 2470 },
      { id: 30502, count: 1, name: 'Hòm Bảo Bối', icon: 2471 }
    ]
  },
  {
    day: 4,
    rewards: [
      { id: 30503, count: 1, name: 'Ngọc Bích', icon: 2472 },
      { id: 30504, count: 1, name: 'Linh Đan', icon: 2473 },
      { id: 30505, count: 1, name: 'Lệnh Bài', icon: 2474 }
    ]
  },
  {
    day: 7,
    rewards: [
      { id: 30506, count: 3, name: 'Đá Quý', icon: 2475 },
      { id: 30507, count: 2, name: 'Thiết Giáp', icon: 2476 },
      { id: 30508, count: 2, name: 'Hỏa Phụng', icon: 2477 }
    ]
  }
];

// 11 Daily Energy tasks for Tab 4 (Năng động)
const ACTIVE_TASKS = [
  { name: 'Báo danh ngày', tip: 'Điểm danh báo danh mỗi ngày nhận Tpoint khóa và năng động', max: 1, score: 5 },
  { name: 'Tân Thủ', tip: 'Hoàn thành hướng dẫn tân thủ', max: 1, score: 5 },
  { name: 'Thiết Cang', tip: 'Tham gia phụ bản Thiết Cang', max: 1, score: 10 },
  { name: 'Thủ Hộ', tip: 'Tham gia hoạt động Thủ Hộ', max: 1, score: 20 },
  { name: 'Tiểu Thí Thân Thủ', tip: 'Khiêu chiến võ công Tiểu Thí Thân Thủ', max: 5, score: 10 },
  { name: 'Hùng Phong', tip: 'Vượt ải phụ bản Hùng Phong', max: 5, score: 30 },
  { name: 'Chuột Vàng', tip: 'Tham gia sự kiện Chuột Vàng', max: 5, score: 30 },
  { name: 'BOSS đột kích', tip: 'Tham gia săn BOSS đột kích', max: 2, score: 50 },
  { name: 'NV hàng ngày', tip: 'Làm nhiệm vụ hàng ngày tuần hoàn', max: 20, score: 1 },
  { name: 'Áp tiêu cá nhân', tip: 'Vận tiêu cá nhân thành công', max: 2, score: 70 },
  { name: 'Liên Trảm', tip: 'Tham gia phó bản Khu Liên Trảm', max: 2, score: 30 }
];

// 4 Milestone Chests for Tab 4 (Năng động cần 30, 100, 500, 700)
const ACTIVE_CHESTS = [
  { need: 30, reward: { id: 30502, count: 1, name: 'Hòm Bảo Bối', icon: 2471 } },
  { need: 100, reward: { id: 30501, count: 1, name: 'Tượng Vàng', icon: 2470 } },
  { need: 500, reward: { id: 30502, count: 2, name: 'Hòm Bảo Bối', icon: 2471 } },
  { need: 700, reward: { id: 30501, count: 2, name: 'Tượng Vàng', icon: 2470 } }
];

const ONLINE_BOX_COOLDOWN_MS = 5 * 60 * 1000;

module.exports = function welfare({ send, save, roles, clients, inventory, notice, now = Date.now }) {
  function initAttendance(r) {
    if (!r) return;
    const date = getVietnamDate();
    r.attendance ??= {};
    if (r.attendance.monthKey && r.attendance.monthKey !== date.monthKey) {
      r.attendance.mask = 0;
      r.attendance.claimedTiers = [];
    }
    r.attendance.monthKey = date.monthKey;
    r.attendance.mask ??= 0;
    r.attendance.claimedTiers ??= [];

    const todayStr = date.monthKey + '-' + String(date.today).padStart(2, '0');
    r.onlineStats ??= {};
    if (r.onlineStats.day !== todayStr) {
      r.onlineStats.day = todayStr;
      r.onlineStats.seconds = 0;
      r.onlineStats.loginAt = Date.now();
      r.onlineStats.claimedOnline = [];
      r.onlineStats.claimedLogins = [];
      r.activeChecked = false;
    }
    r.onlineStats.claimedOnline ??= [];
    r.onlineStats.claimedLogins ??= [];
    r.activeScore ??= 5;
    r.activeChecked ??= true;
    r.activeWeekMask ??= 1;
    r.claimedActiveChests ??= [];
  }

  function sendSign(ws) {
    const r = ws.role;
    initAttendance(r);
    const date = getVietnamDate();
    const signedCount = countBits(r.attendance.mask);
    const tierStates = signTiers.map(t => {
      let state = 0;
      if (r.attendance.claimedTiers.includes(t.day)) state = 2; // claimed
      else if (signedCount >= t.day) state = 1; // ready to claim
      else state = 0; // not reached
      return { ...t, state };
    });

    const focusTier = tierStates.find(t => t.state === 1) || tierStates.find(t => t.state === 0) || tierStates[0];

    send(ws, 550, w => {
      w.u8(1); // open = 1
      w.u8(date.month);
      w.u8(date.daysInMonth);
      w.u8(date.today);
      w.u8(date.firstWeekday);
      w.u32(r.attendance.mask);
      w.u8(focusTier?.day || 2);
      w.u8(tierStates.length);
      for (const t of tierStates) {
        w.u8(t.day);
        w.u8(t.state);
        w.u8(t.rewards.length);
        for (const rw of t.rewards) {
          w.i32(rw.id).i32(rw.count).str(rw.name).i32(rw.icon);
        }
      }
    });
  }

  function checkSign(ws) {
    const r = ws.role;
    initAttendance(r);
    const date = getVietnamDate();
    const todayBit = 1 << date.today;
    if ((r.attendance.mask & todayBit) !== 0) {
      notice(ws, 'Hôm nay bạn đã tích lũy rồi.');
      return true;
    }
    r.attendance.mask |= todayBit;
    // Reward for daily sign: 10,000 copper + 500 locked gold + 1 Chan Khi Don
    r.copper = (r.copper || 0) + 10000;
    r.wallet ??= { gold: 1000, locked: 0 };
    r.wallet.locked = (r.wallet.locked || 0) + 500;
    inventory.grant(r, 2010, 1);
    save();
    inventory.snapshot(ws);
    send(ws, 850, w => w.f64(r.wallet.gold).f64(r.wallet.locked).f64(0));
    notice(ws, `Tích lũy ngày ${date.today} thành công! Nhận 10.000 Đồng, 500 Vàng khóa và 1 Chân Khí Đơn.`);
    sendSign(ws);
    return true;
  }

  function claimTier(ws, b) {
    const r = ws.role;
    initAttendance(r);
    const targetDay = b && b.length ? b[0] : 0;
    const tier = signTiers.find(t => t.day === targetDay);
    if (!tier) {
      notice(ws, 'Mốc tích lũy không hợp lệ.');
      return true;
    }
    if (r.attendance.claimedTiers.includes(targetDay)) {
      notice(ws, 'Phần thưởng mốc này đã được nhận rồi.');
      return true;
    }
    const signedCount = countBits(r.attendance.mask);
    if (signedCount < targetDay) {
      notice(ws, `Chưa đủ điều kiện tích lũy (yêu cầu tích lũy đủ ${targetDay} ngày, hiện có ${signedCount} ngày).`);
      return true;
    }
    for (const rw of tier.rewards) {
      inventory.grant(r, rw.id, rw.count);
    }
    r.attendance.claimedTiers.push(targetDay);
    save();
    inventory.snapshot(ws);
    notice(ws, `Nhận thưởng mốc tích lũy ${targetDay} ngày thành công!`);
    sendSign(ws);
    return true;
  }

  function sendOnline(ws) {
    const r = ws.role;
    initAttendance(r);
    const onlineSec = Math.floor((r.onlineStats.seconds || 0) + (Date.now() - (r.onlineStats.loginAt || Date.now())) / 1000);
    const loginDays = Math.max(1, r.attendance ? countBits(r.attendance.mask) : 1);

    send(ws, 551, w => {
      w.i32(onlineSec);
      w.u8(onlineTiers.length);
      for (const t of onlineTiers) {
        w.u16(t.minutes);
        w.u8(t.rewards.length);
        for (const rw of t.rewards) {
          w.i32(rw.id).i32(rw.count).str(rw.name).i32(rw.icon);
        }
      }
      w.u8(loginDays);
      w.u8(loginTiers.length);
      for (const lt of loginTiers) {
        w.u8(lt.day);
        const claimed = (r.onlineStats.claimedLogins || []).includes(lt.day);
        const state = claimed ? 2 : (loginDays >= lt.day ? 1 : 0);
        w.u8(state);
        w.u8(lt.rewards.length);
        for (const rw of lt.rewards) {
          w.i32(rw.id).i32(rw.count).str(rw.name).i32(rw.icon);
        }
      }
    });
    sendBox(ws);
  }

  function claimLogin(ws, b) {
    const r = ws.role;
    initAttendance(r);
    const targetDay = b && b.length ? (b.length >= 4 ? b.readInt32BE(0) : b[0]) : 0;
    const tier = loginTiers.find(t => t.day === targetDay);
    if (!tier) {
      sendOnline(ws);
      return true;
    }
    r.onlineStats.claimedLogins ??= [];
    if (r.onlineStats.claimedLogins.includes(targetDay)) {
      notice(ws, 'Phần thưởng đăng nhập mốc này đã nhận rồi.');
      sendOnline(ws);
      return true;
    }
    const loginDays = Math.max(1, r.attendance ? countBits(r.attendance.mask) : 1);
    if (loginDays < targetDay) {
      notice(ws, `Chưa đủ điều kiện (yêu cầu đăng nhập đủ ${targetDay} ngày, hiện có ${loginDays} ngày).`);
      sendOnline(ws);
      return true;
    }
    for (const rw of tier.rewards) {
      inventory.grant(r, rw.id, rw.count);
    }
    r.onlineStats.claimedLogins.push(targetDay);
    save();
    inventory.snapshot(ws);
    notice(ws, `Nhận thưởng đăng nhập ${targetDay} ngày thành công!`);
    sendOnline(ws);
    return true;
  }

  function sendBox(ws) {
    // The original client subtracts elapsed milliseconds / 1000 from cd.
    const seconds = Math.max(0, Math.ceil(((ws.role.onlineBoxNextAt || 0) - now()) / 1000));
    send(ws, 552, w => {
      w.u8(1);
      w.i32(seconds);
    });
  }

  function claimBox(ws) {
    const r = ws.role;
    if ((r.onlineBoxNextAt || 0) > now()) {
      sendBox(ws);
      notice(ws, 'Hộp quà đang hồi, hãy đợi đủ 5 phút giữa hai lần nhận.');
      return true;
    }

    // Stage both rewards so a full bag cannot leave a partial grant behind.
    const staged = structuredClone(r);
    if (!inventory.grant(staged, 30101, 5) || !inventory.grant(staged, 30201, 5)) {
      sendBox(ws);
      notice(ws, 'Túi đồ đã đầy, không thể nhận hộp quà.');
      return true;
    }
    r.inventory = staged.inventory;
    r.onlineBoxNextAt = now() + ONLINE_BOX_COOLDOWN_MS;
    save();
    inventory.snapshot(ws);
    sendBox(ws);
    notice(ws, 'Nhận hộp quà may mắn thành công!');
    return true;
  }

  function sendActive(ws) {
    const r = ws.role;
    initAttendance(r);
    const score = r.activeScore || 5;

    send(ws, 553, w => {
      w.i32(score); // score
      w.i32(100);   // max
      w.u8(1);      // vip
      w.u8(r.activeChecked ? 1 : 0); // checked
      w.u8(r.activeWeekMask || 1);   // week
      
      // 11 tasks
      w.u16(ACTIVE_TASKS.length);
      for (const t of ACTIVE_TASKS) {
        w.str(t.name);
        w.str(t.tip);
        let done = 0;
        if (t.name === 'Báo danh ngày') done = r.activeChecked ? 1 : 0;
        w.u16(done);
        w.u16(t.max);
        w.u16(t.score);
      }

      // 4 chests
      w.u8(ACTIVE_CHESTS.length);
      for (let i = 0; i < ACTIVE_CHESTS.length; i++) {
        const c = ACTIVE_CHESTS[i];
        const chestIdx = i + 1;
        w.i32(c.reward.id).i32(c.reward.count).str(c.reward.name).i32(c.reward.icon);
        w.i32(c.need);
        let state = 0;
        if (r.claimedActiveChests?.includes(chestIdx)) state = 2; // claimed
        else if (score >= c.need) state = 1; // ready to claim
        else state = 0; // unmet
        w.u8(state);
      }
    });
  }

  function checkActive(ws) {
    const r = ws.role;
    initAttendance(r);
    if (r.activeChecked) {
      notice(ws, 'Hôm nay bạn đã báo danh rồi.');
      sendActive(ws);
      return true;
    }
    r.activeChecked = true;
    r.activeScore = (r.activeScore || 0) + 5;
    r.activeWeekMask = (r.activeWeekMask || 0) | 1;
    r.wallet ??= { gold: 1000, locked: 0 };
    r.wallet.locked = (r.wallet.locked || 0) + 10;
    save();
    notice(ws, 'Báo danh thành công! Nhận 5 điểm Năng Động và 10 Tpoint khóa.');
    sendActive(ws);
    return true;
  }

  function claimChest(ws, b) {
    const r = ws.role;
    initAttendance(r);
    const chestIdx = b && b.length ? b[0] : 1;
    const chestDef = ACTIVE_CHESTS[chestIdx - 1];
    if (!chestDef) {
      sendActive(ws);
      return true;
    }
    r.claimedActiveChests ??= [];
    if (r.claimedActiveChests.includes(chestIdx)) {
      notice(ws, 'Rương năng động này đã nhận rồi.');
      sendActive(ws);
      return true;
    }
    const score = r.activeScore || 5;
    if (score < chestDef.need) {
      notice(ws, `Chưa đủ năng động (cần ${chestDef.need}, hiện có ${score}).`);
      sendActive(ws);
      return true;
    }
    r.claimedActiveChests.push(chestIdx);
    inventory.grant(r, chestDef.reward.id, chestDef.reward.count);
    save();
    inventory.snapshot(ws);
    notice(ws, `Nhận ${chestDef.reward.name} thành công!`);
    sendActive(ws);
    return true;
  }

  function sendBenefit(ws) {
    const r = ws.role;
    send(ws, 554, w => {
      w.f64(r.exp || 0); // exp
      w.i32(r.monstersKilled || 0); // monsters
      w.i32(r.pveBestCombo || 0); // pve
      w.i32(r.zhenqi || 0); // chanKhi
      w.i32(r.bossesKilled || 0); // boss
      w.i32(r.tasksCompleted || 0); // tasks
      w.u8(9); // advice
    });
  }

  function sendAffiche(ws) {
    send(ws, 559, w => {
      w.u8(1); // list length
      w.f64(Date.now());
      w.str('Chào mừng đại hiệp đến với Võ Lâm Chân Mệnh (Mộng Chí Tôn)! Hãy tích cực tích lũy mỗi ngày để nhận quà khủng.');
    });
  }

  function redeemCode(ws, b) {
    const r = ws.role;
    if (!r) return true;
    // Short codes such as VIP888 are guessable: cap the wrong guesses per role.
    const now = Date.now();
    r.codeGuard ||= { fails: [], blockedUntil: 0 };
    if (r.codeGuard.blockedUntil > now) {
      notice(ws, 'Nhập sai quá nhiều lần, thử lại sau ít phút.');
      return true;
    }
    const failAttempt = () => {
      const guard = r.codeGuard;
      guard.fails = guard.fails.filter(at => at > now - 60000);
      guard.fails.push(now);
      if (guard.fails.length >= 5) { guard.blockedUntil = now + 600000; guard.fails = []; }
    };
    let code = '';
    try {
      if (b && b.length >= 2) {
        const len = b.readUInt16BE(0);
        if (b.length >= 2 + len) {
          code = b.toString('utf8', 2, 2 + len).trim().toUpperCase();
        }
      }
    } catch (e) {}
    if (!code) {
      failAttempt();
      notice(ws, 'Mã Giftcode không hợp lệ!');
      return true;
    }
    r.redeemedCodes ||= {};
    if (r.redeemedCodes[code]) {
      notice(ws, 'Mã Giftcode này đã được sử dụng!');
      return true;
    }
    const gifts = {
      'TANTHU': {
        copper: 100000, locked: 500, gold: 0,
        items: [
          { id: 30101, count: 50, name: 'Quy Đơn', icon: 2469 },
          { id: 30201, count: 50, name: 'Ninh Hoàn', icon: 2468 },
          { id: 1101, count: 2, name: 'Kinh Nghiệm Đơn (x2)', icon: 2226 },
          { id: 2010, count: 5, name: 'Chân Khí Đơn', icon: 2225 }
        ]
      },
      'MCT2026': {
        copper: 200000, locked: 1000, gold: 100,
        items: [
          { id: 2011, count: 5, name: 'Chân Khí Đơn (Trung)', icon: 2225 },
          { id: 1101, count: 5, name: 'Kinh Nghiệm Đơn (x2)', icon: 2226 },
          { id: 30401, count: 20, name: 'Cỏ Khô', icon: 2464 }
        ]
      },
      'MONGCHITON': {
        copper: 500000, locked: 2000, gold: 500,
        items: [
          { id: 991401, count: 1, name: 'Túi Thần Bí', icon: 2462 },
          { id: 2012, count: 5, name: 'Chân Khí Đơn (Đại)', icon: 2225 }
        ]
      },
      'VIP888': {
        copper: 888888, locked: 888, gold: 888,
        items: [
          { id: 1101, count: 10, name: 'Kinh Nghiệm Đơn (x2)', icon: 2226 },
          { id: 2010, count: 20, name: 'Chân Khí Đơn', icon: 2225 }
        ]
      }
    };
    const gift = gifts[code];
    if (!gift) {
      failAttempt();
      notice(ws, 'Mã Giftcode không tồn tại hoặc đã hết hạn!');
      return true;
    }
    r.redeemedCodes[code] = Date.now();
    if (gift.copper) r.copper = (r.copper || 0) + gift.copper;
    if (gift.locked || gift.gold) {
      r.wallet ??= { gold: 1000, locked: 0 };
      r.wallet.locked = (r.wallet.locked || 0) + (gift.locked || 0);
      r.wallet.gold = (r.wallet.gold || 0) + (gift.gold || 0);
    }
    for (const it of gift.items) {
      inventory.grant(r, it.id, it.count);
    }
    save();
    inventory.snapshot(ws);
    if (gift.locked || gift.gold) {
      send(ws, 850, w => w.f64(r.wallet.gold).f64(r.wallet.locked).f64(0));
    }
    send(ws, 115, w => w.f64(r.copper || 0).f64(0));
    send(ws, 555, w => {
      w.i32(gift.copper || 0);
      w.i32(gift.locked || 0);
      w.i32(gift.gold || 0);
      w.u8(gift.items.length);
      for (const it of gift.items) {
        w.i32(it.id).i32(it.count).str(it.name).i32(it.icon || it.id);
      }
    });
    send(ws, 556, w => {
      w.u8(1).str('Nhận Giftcode thành công!');
    });
    notice(ws, `Đổi mã Giftcode "${code}" thành công!`);
    return true;
  }

  function handle(ws, id, b) {
    if (id < 530 || id > 543) return false;
    if (id === 530) { sendSign(ws); return true; }
    if (id === 531) { return checkSign(ws); }
    if (id === 532) { return claimTier(ws, b); }
    if (id === 533) { sendOnline(ws); return true; }
    if (id === 534) { return claimLogin(ws, b); }
    if (id === 535) { return claimBox(ws); }
    if (id === 536) { sendActive(ws); return true; }
    if (id === 537) { return checkActive(ws); }
    if (id === 538) { return claimChest(ws, b); }
    if (id === 539) { sendBenefit(ws); return true; }
    if (id === 541) { return redeemCode(ws, b); }
    if (id === 543) { sendAffiche(ws); return true; }
    return true;
  }

  return {
    init: initAttendance,
    handle,
    sendSign,
    checkSign,
    claimTier,
    sendOnline,
    sendActive,
    signTiers,
    onlineTiers,
    loginTiers,
    ACTIVE_TASKS,
    ACTIVE_CHESTS
  };
};
module.exports.signTiers = signTiers;
module.exports.onlineTiers = onlineTiers;
module.exports.loginTiers = loginTiers;
module.exports.ACTIVE_TASKS = ACTIVE_TASKS;
module.exports.ACTIVE_CHESTS = ACTIVE_CHESTS;
module.exports.getVietnamDate = getVietnamDate;
