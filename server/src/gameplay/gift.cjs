// Gift & Event Panel System ("Thời hạn đổi thưởng" / Nhận quà / Code)
// Implements client protocol for Packet 1240 (List), 1241 (Info), 1242 (Claim)
// and S.List (1260), S.Info (1261), S.Dots (1265)
// Reference: chunk-HGOYDMSI.js (zt, Qt, ee)
const inventoryTransactions = require('./inventory.cjs');

module.exports = function createGiftSystem({ send, save, inventory, notice, roles = () => [] }) {
  const EVENTS = [
    {
      id: 1,
      name: "Quà Thăng Cấp",
      isNew: 1,
      contents: [
        {
          id: 101,
          reqLevel: 10,
          text: "Đạt cấp 10 nhận thưởng:",
          awards: [
            { id: 30101, count: 20, name: "Quy Đơn", icon: 2469, bind: 1 },
            { id: 30201, count: 20, name: "Ninh Hoàn", icon: 2468, bind: 1 },
            { id: 2010, count: 2, name: "Chân Khí Đơn", icon: 2225, bind: 1 },
          ]
        },
        {
          id: 102,
          reqLevel: 20,
          text: "Đạt cấp 20 nhận thưởng:",
          awards: [
            { id: 30101, count: 50, name: "Quy Đơn", icon: 2469, bind: 1 },
            { id: 30201, count: 50, name: "Ninh Hoàn", icon: 2468, bind: 1 },
            { id: 1101, count: 1, name: "Kinh Nghiệm Đơn (x2)", icon: 2226, bind: 1 },
            { id: 2010, count: 5, name: "Chân Khí Đơn", icon: 2225, bind: 1 },
          ]
        },
        {
          id: 103,
          reqLevel: 30,
          text: "Đạt cấp 30 nhận thưởng:",
          awards: [
            { id: 30101, count: 100, name: "Quy Đơn", icon: 2469, bind: 1 },
            { id: 30201, count: 100, name: "Ninh Hoàn", icon: 2468, bind: 1 },
            { id: 1101, count: 2, name: "Kinh Nghiệm Đơn (x2)", icon: 2226, bind: 1 },
            { id: 2011, count: 2, name: "Chân Khí Đơn (Trung)", icon: 2225, bind: 1 },
          ]
        },
        {
          id: 104,
          reqLevel: 40,
          text: "Đạt cấp 40 nhận thưởng:",
          awards: [
            { id: 30101, count: 200, name: "Quy Đơn", icon: 2469, bind: 1 },
            { id: 30201, count: 200, name: "Ninh Hoàn", icon: 2468, bind: 1 },
            { id: 2011, count: 5, name: "Chân Khí Đơn (Trung)", icon: 2225, bind: 1 },
            { id: 30401, count: 20, name: "Cỏ Khô", icon: 2464, bind: 1 },
          ]
        },
        {
          id: 105,
          reqLevel: 50,
          text: "Đạt cấp 50 nhận thưởng:",
          awards: [
            { id: 30101, count: 500, name: "Quy Đơn", icon: 2469, bind: 1 },
            { id: 30201, count: 500, name: "Ninh Hoàn", icon: 2468, bind: 1 },
            { id: 2012, count: 5, name: "Chân Khí Đơn (Đại)", icon: 2225, bind: 1 },
            { id: 991401, count: 1, name: "Túi Thần Bí", icon: 2462, bind: 1 },
          ]
        }
      ]
    },
    {
      id: 2,
      name: "Quà Tân Thủ",
      isNew: 1,
      contents: [
        {
          id: 201,
          reqLevel: 1,
          text: "Quà Gia Nhập Giang Hồ:",
          awards: [
            { id: 30101, count: 50, name: "Quy Đơn", icon: 2469, bind: 1 },
            { id: 30201, count: 50, name: "Ninh Hoàn", icon: 2468, bind: 1 },
            { id: 2010, count: 5, name: "Chân Khí Đơn", icon: 2225, bind: 1 },
          ]
        },
        {
          id: 202,
          reqLevel: 5,
          text: "Hành Trang Bôn Ba:",
          awards: [
            { id: 1101, count: 2, name: "Kinh Nghiệm Đơn (x2)", icon: 2226, bind: 1 },
            { id: 30401, count: 10, name: "Cỏ Khô", icon: 2464, bind: 1 },
            { id: 2010, count: 3, name: "Chân Khí Đơn", icon: 2225, bind: 1 },
          ]
        }
      ]
    },
    {
      id: 3,
      name: "Quà Đăng Nhập",
      isNew: 0,
      contents: [
        {
          id: 301,
          reqDays: 1,
          text: "Đăng nhập ngày đầu tiên:",
          awards: [
            { id: 30101, count: 30, name: "Quy Đơn", icon: 2469, bind: 1 },
            { id: 30201, count: 30, name: "Ninh Hoàn", icon: 2468, bind: 1 },
          ]
        },
        {
          id: 302,
          reqDays: 2,
          text: "Đăng nhập ngày thứ hai:",
          awards: [
            { id: 1101, count: 1, name: "Kinh Nghiệm Đơn (x2)", icon: 2226, bind: 1 },
            { id: 2010, count: 5, name: "Chân Khí Đơn", icon: 2225, bind: 1 },
          ]
        },
        {
          id: 303,
          reqDays: 3,
          text: "Đăng nhập ngày thứ ba:",
          awards: [
            { id: 2011, count: 2, name: "Chân Khí Đơn (Trung)", icon: 2225, bind: 1 },
            { id: 30401, count: 15, name: "Cỏ Khô", icon: 2464, bind: 1 },
          ]
        }
      ]
    }
  ];

  function getClaimableIds(r) {
    if (!r) return [];
    const list = [];
    const claimed = r.claimedGifts || {};
    for (const ev of EVENTS) {
      let canAny = false;
      for (const c of ev.contents) {
        if (claimed[c.id]) continue;
        if (c.reqLevel && (r.level || 1) >= c.reqLevel) { canAny = true; break; }
        if (c.reqDays && (r.attendance?.loginDays || 1) >= c.reqDays) { canAny = true; break; }
      }
      if (canAny) list.push(ev.id);
    }
    return list;
  }

  function sendEventList(ws, tab = 1) {
    send(ws, 1260, w => {
      w.i32(tab);
      w.str("Thời hạn đổi thưởng");
      w.u16(EVENTS.length);
      for (const ev of EVENTS) {
        w.i32(ev.id);
        w.str(ev.name);
        w.u8(ev.isNew ? 1 : 0);
      }
      w.u16(0); // npcEvents count
    });
    sendDots(ws);
  }

  function sendEventInfo(ws, eventId) {
    const ev = EVENTS.find(e => e.id === eventId) || EVENTS[0];
    const r = ws.role;
    const claimed = r?.claimedGifts || {};
    send(ws, 1261, w => {
      w.i32(ev.id);
      w.u16(ev.contents.length);
      for (let i = 0; i < ev.contents.length; i++) {
        const c = ev.contents[i];
        w.i32(c.id);
        w.u8(3); // view 3 (standard gift card with awards + button)
        w.str(c.text);
        w.u8(c.awards.length);
        for (const a of c.awards) {
          w.i32(a.id);
          w.i32(a.count);
          w.str(a.name);
          w.i32(a.icon || a.id);
          w.u8(a.bind ? 1 : 0);
        }
        w.i32(i + 1); // order
        const isClaimed = !!claimed[c.id];
        let canClaim = false;
        if (c.reqLevel) canClaim = (r?.level || 1) >= c.reqLevel;
        else if (c.reqDays) canClaim = (r?.attendance?.loginDays || 1) >= c.reqDays;

        const btnText = isClaimed ? "Đã nhận" : (canClaim ? "Nhận" : "Chưa đạt");
        w.str(btnText);
      }
    });
  }

  function sendDots(ws) {
    const r = ws.role;
    const claimable = getClaimableIds(r);
    send(ws, 1265, w => {
      w.u16(claimable.length);
      for (const id of claimable) w.i32(id);
      w.u8(1); // fresh
    });
  }

  function claimGift(ws, eventId, contentId) {
    const r = ws.role;
    if (!r) return true;
    if (r.claimedGifts?.[contentId]) {
      notice(ws, "Phần thưởng này đã được nhận rồi!");
      return true;
    }
    let found = null, parentEv = null;
    for (const ev of EVENTS) {
      for (const c of ev.contents) {
        if (c.id === contentId) { found = c; parentEv = ev; break; }
      }
      if (found) break;
    }
    if (!found) {
      notice(ws, "Không tìm thấy phần thưởng!");
      return true;
    }
    if (found.reqLevel && (r.level || 1) < found.reqLevel) {
      notice(ws, `Chưa đạt cấp ${found.reqLevel} để nhận thưởng!`);
      return true;
    }
    if (found.reqDays && (r.attendance?.loginDays || 1) < found.reqDays) {
      notice(ws, `Cần đăng nhập tích lũy đủ ${found.reqDays} ngày!`);
      return true;
    }

    const grantAwards = tx => {
      for (const a of found.awards) tx.grant(a.id, a.count);
    };
    try {
      if (typeof inventory.transaction === 'function') inventory.transaction(r, grantAwards);
      else inventoryTransactions.transaction(r, grantAwards, inventory);
    } catch (error) {
      if (!(error instanceof inventoryTransactions.TransactionAborted)) throw error;
      notice(ws, "Túi đồ đã đầy hoặc phần thưởng không hợp lệ, chưa thể nhận quà.");
      return true;
    }
    r.claimedGifts ||= {};
    r.claimedGifts[contentId] = Date.now();
    save();
    inventory.snapshot(ws);
    notice(ws, "Nhận thưởng thành công!");
    sendEventInfo(ws, parentEv.id);
    sendDots(ws);
    return true;
  }

  function handle(ws, id, b) {
    if (id === 1240) {
      const tab = b && b.length >= 4 ? b.readInt32BE(0) : 1;
      sendEventList(ws, tab);
      return true;
    }
    if (id === 1241) {
      const evId = b && b.length >= 4 ? b.readInt32BE(0) : 1;
      sendEventInfo(ws, evId);
      return true;
    }
    if (id === 1242) {
      const evId = b && b.length >= 4 ? b.readInt32BE(0) : 1;
      const contentId = b && b.length >= 8 ? b.readInt32BE(4) : 0;
      claimGift(ws, evId, contentId);
      return true;
    }
    return false;
  }

  return {
    handle,
    sendEventList,
    sendEventInfo,
    sendDots,
    claimGift,
    getClaimableIds,
    EVENTS
  };
};
