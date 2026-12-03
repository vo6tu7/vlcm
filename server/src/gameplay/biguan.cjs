// Bế Quan (Closed Door Meditation / Offline Cultivation)
// Protocol:
// C.Open (740): [u8(4), u32(hash)] -> S.BiguanState (756): [i32(sec), i32(exp), i32(zhenqi)]
// C.Biguan (744): [u8(act)] -> 1: Claim x1, 2: ClaimDouble x2 (requires Bùa Bế Quan 1015)
// S.Result (758): [u8(4), u8(act), u8(status), i32(exp), i32(zhenqi)]
// S.BiguanTip (759): Notification when reached 12 hours (empty)

const MAX_SEC = 43200; // 12 hours maximum
const BUA_BE_QUAN_ID = 1015;

module.exports = function ({ send, save, inventory, reward, self, sheet, resources, notice, stats, clients, world }) {
  function getExpRate(level) {
    return Math.max(1, (level || 1) * 0.05 + 1);
  }

  function getZhenqiRate(level) {
    return Math.max(0.05, (level || 1) * 0.003 + 0.05);
  }

  function getState(r) {
    r.biguan ??= { startedAt: Date.now() - 3600000, auto: true };
    if (!r.biguan.startedAt) r.biguan.startedAt = Date.now() - 3600000;
    const now = Date.now();
    const elapsedSec = Math.floor(Math.max(0, now - r.biguan.startedAt) / 1000);
    const sec = Math.min(MAX_SEC, elapsedSec);
    const exp = Math.floor(sec * getExpRate(r.level || 1));
    const zhenqi = Math.floor(sec * getZhenqiRate(r.level || 1));
    return { sec, exp, zhenqi };
  }

  function sendState(ws) {
    const r = ws.role;
    if (!r) return;
    const { sec, exp, zhenqi } = getState(r);
    send(ws, 756, w => w.i32(sec).i32(exp).i32(zhenqi));
    if (sec >= MAX_SEC) {
      send(ws, 759, () => {});
    }
  }

  function handle(ws, id, b) {
    // Packet 740: Open/Query Biguan (system = 4)
    if (id === 740) {
      if (b.length !== 5 || b[0] !== 4) return false;
      sendState(ws);
      return true;
    }

    // Packet 744: Claim Biguan rewards
    if (id === 744) {
      if (b.length !== 1) throw Error('biguan action length');
      const act = b[0];
      if (act !== 1 && act !== 2) return false;
      const r = ws.role;
      if (!ws.ready || !r) return true;

      const { sec, exp, zhenqi } = getState(r);
      if (sec <= 0 || (exp <= 0 && zhenqi <= 0)) {
        notice(ws, 'Thời gian bế quan quá ngắn, chưa thể nhận thưởng.');
        send(ws, 758, w => w.u8(4).u8(act).u8(0).i32(0).i32(0)); // 0: Fail
        return true;
      }

      let mult = 1;
      if (act === 2) {
        // Double rewards: requires Bùa Bế Quan (1015)
        const inv = r.inventory;
        const it = inv?.slots?.find(v => v.id === BUA_BE_QUAN_ID && v.slot >= 100 && v.count > 0);
        if (!it) {
          notice(ws, 'Trong túi không có Bùa Bế Quan.');
          send(ws, 758, w => w.u8(4).u8(2).u8(2).i32(0).i32(0)); // 2: Refused
          return true;
        }
        inventory.consume(r, it.slot, 1);
        inventory.snapshot(ws);
        mult = 2;
      }

      const finalExp = exp * mult;
      const finalZhenqi = zhenqi * mult;

      // Reset bế quan timer for next round
      r.biguan.startedAt = Date.now();

      // Award EXP & handle possible level up
      const oldLevel = r.level || 1;
      const levels = reward(r, finalExp, 0);

      // Award Zhenqi
      r.zhenqi ??= { now: 1000, max: 1000000 };
      r.zhenqi.now = Math.min(r.zhenqi.max, r.zhenqi.now + finalZhenqi);

      if (levels && stats) {
        r.combat.hp = stats(r).hp;
        r.combat.mp = stats(r).mp;
      }

      save();

      // Send Result packet (758)
      send(ws, 758, w => w.u8(4).u8(act).u8(1).i32(finalExp).i32(finalZhenqi)); // 1: OK

      // Send updated BiguanState (756)
      send(ws, 756, w => w.i32(0).i32(0).i32(0));

      // Send Zhenqi update packet (751)
      send(ws, 751, w => w.i32(r.zhenqi.now).i32(r.zhenqi.max).u8(0).u16(0).u8(0));

      // Sync character HUD
      self(ws);
      sheet(ws);
      resources(ws);
      if (levels && ws.entity && world) {
        for (const peer of world.observers(ws.entity)) {
          send(peer, 110, w => w.u32(r.id).i32(r.combat.hp).i32(stats(r).hp));
        }
        send(ws, 110, w => w.u32(r.id).i32(r.combat.hp).i32(stats(r).hp));
      }

      notice(ws, `Nhận thành công ${finalExp.toLocaleString()} EXP và ${finalZhenqi.toLocaleString()} Chân khí từ bế quan.`);
      return true;
    }

    return false;
  }

  function login(ws) {
    if (!ws.role) return;
    ws.role.biguan ??= { startedAt: Date.now() - 3600000, auto: true };
    if (!ws.role.biguan.startedAt) ws.role.biguan.startedAt = Date.now() - 3600000;
    sendState(ws);
  }

  return {
    handle,
    login,
    getState,
    sendState,
  };
};
