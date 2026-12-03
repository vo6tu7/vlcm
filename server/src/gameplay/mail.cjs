const inventoryModule = require('./inventory.cjs');
const goods = new Set(inventoryModule.itemDefinitions.map(item => item.id));
const MAX_ATTACHMENT_VALUE = 0x7fffffff;
const MAX_BALANCE = Number.MAX_SAFE_INTEGER;
const FLAGS = Object.freeze({ Read: 1, Gift: 2, Claimed: 4, System: 8, Pinned: 16 });
const GOT = Object.freeze({ Items: 1, Copper: 2, Gold: 4, Locked: 8, Exp: 16, Zhenqi: 32 });
const CODES = Object.freeze({ OK: 0, Gone: 1, NoGift: 2, BagFull: 3, MoneyFull: 4, NeedConfirm: 5, Busy: 6, Nothing: 7 });
const TTL_SECONDS = 30 * 86400;
const MAX_BATCH = 100;
const MAX_ITEMS = 16; // gotLines is a u16, one bit per attachment.

module.exports = function ({ send, clients, roles, save, inventory }) {
  function init(r) {
    r.mailbox ||= [];
  }

  function validAmount(value, max = MAX_ATTACHMENT_VALUE) {
    return Number.isSafeInteger(value) && value >= 0 && value <= max;
  }

  function validateItems(items) {
    if (!Array.isArray(items)) throw new Error('Invalid mail items: expected an array');
    if (items.length > MAX_ITEMS) throw new Error('Invalid mail items: at most 16 attachments');
    for (const item of items) {
      if (!item || !Number.isSafeInteger(item.id) || !goods.has(item.id)) throw new Error('Invalid mail item id');
      if (!validAmount(item.count) || item.count === 0) throw new Error('Invalid mail item count');
    }
  }

  function giftMask(mail) {
    return ((mail.items?.length || 0) > 0 ? GOT.Items : 0)
      | (mail.copper > 0 ? GOT.Copper : 0) | (mail.gold > 0 ? GOT.Gold : 0);
  }

  function receivedMask(mail) {
    let got = mail.got || 0;
    const n = mail.items?.length || 0;
    if (n > 0 && n <= 16 && ((mail.gotLines || 0) & (2 ** n - 1)) === 2 ** n - 1) got |= GOT.Items;
    return got;
  }

  function fullyClaimed(mail, required = giftMask(mail)) {
    return !!mail.claimed || !!(mail.flags & FLAGS.Claimed)
      || (required !== 0 && (receivedMask(mail) & required) === required);
  }

  function failure(reason, code) { return { success: false, reason, code }; }

  function remember(object, keys) {
    const descriptors = keys.map(key => [key, Object.getOwnPropertyDescriptor(object, key)]);
    return () => {
      for (const [key, descriptor] of descriptors) {
        if (descriptor) Object.defineProperty(object, key, descriptor);
        else delete object[key];
      }
    };
  }

  // System issuance. Nếu sau này cần player-to-player, tạo
  // sendPlayerMail(senderRole, recipientRole, itemsWithSlots) riêng dùng
  // inventory.transaction. Chưa có UI compose trong Phase 1b.
  function sendMail(recipientId, { title, sender = 'Hệ Thống', content = '', items = [], copper = 0, gold = 0 } = {}) {
    const role = roles().find(r => r.id === recipientId);
    if (!Number.isSafeInteger(recipientId) || recipientId <= 0 || !role) throw new Error('Mail recipient not found');
    if (typeof title !== 'string' || typeof sender !== 'string' || typeof content !== 'string') throw new Error('Invalid mail text');
    validateItems(items);
    if (!validAmount(copper)) throw new Error('Invalid mail copper amount');
    if (!validAmount(gold)) throw new Error('Invalid mail gold amount');
    if (role.mailbox != null && !Array.isArray(role.mailbox)) throw new Error('Invalid mailbox');
    const id = (role.mailbox?.length > 0 ? Math.max(...role.mailbox.map(m => m.id)) : 0) + 1;
    if (!Number.isSafeInteger(id) || id <= 0 || id > MAX_ATTACHMENT_VALUE) throw new Error('Mail id overflow');
    const mail = {
      id,
      title: title.slice(0, 100),
      sender: sender.slice(0, 50),
      content: content.slice(0, 1000),
      time: Date.now(),
      read: false,
      claimed: false,
      // Item instance metadata is not supported in Phase 1b.
      items: items.map(it => ({ id: it.id, count: it.count })),
      copper,
      gold,
      got: 0,
      gotLines: 0,
      flags: FLAGS.System,
    };
    if (giftMask(mail)) mail.flags |= FLAGS.Gift;
    init(role);
    role.mailbox.push(mail);
    const peer = [...clients].find(p => p.ready && p.role?.id === recipientId);
    if (peer) {
      send(peer, 112, w => w.u8(0).str(`Bạn có thư mới từ ${sender}: ${title}`));
      send(peer, 2423, w => w.i32(mail.id).u8(mailFlags(mail)).str(mail.sender).str(mail.title));
      summary(peer);
    }
    save();
    return mail;
  }

  function broadcastSystemMail({ title, sender = 'Hệ Thống', content = '', items = [], copper = 0, gold = 0 }) {
    let count = 0;
    for (const r of roles()) {
      if (sendMail(r.id, { title, sender, content, items, copper, gold })) {
        count++;
      }
    }
    return count;
  }

  function list(ws) {
    const r = ws.role;
    init(r);
    return r.mailbox.map(m => ({
      id: m.id,
      title: m.title,
      sender: m.sender,
      time: m.time,
      read: m.read,
      claimed: m.claimed,
      hasAttachments: (m.items && m.items.length > 0) || m.copper > 0 || m.gold > 0,
    }));
  }

  function read(ws, mailId) {
    const r = ws.role;
    init(r);
    const mail = r.mailbox.find(m => m.id === mailId);
    if (!mail) return null;
    const restore = remember(mail, ['read', 'flags']);
    try { mail.read = true; mail.flags = mailFlags(mail); save(); }
    catch (error) { restore(); throw error; }
    return mail;
  }

  function claimBatch(ws, selection) {
    const r = ws.role;
    if (!selection.length) return failure('Nothing', CODES.Nothing);
    if (selection.length > MAX_BATCH) return failure('Busy', CODES.Busy);
    const plans = [];
    let copper = 0, gold = 0;
    for (const { id, index } of selection) {
      const mail = r.mailbox?.find(m => m.id === id);
      if (!mail || fullyClaimed(mail)) return failure('Gone', CODES.Gone);
      const items = mail.items || [], required = giftMask(mail), got = receivedMask(mail);
      if (!required) return failure('NoGift', CODES.NoGift);
      // Refuse legacy mail that cannot be represented by the fixed gotLines tail.
      if (items.length > MAX_ITEMS) return failure('Busy', CODES.Busy);
      let lines = mail.gotLines || 0;
      let pendingItems, paidCopper = 0, paidGold = 0, nextGot = got;
      if (index !== undefined) {
        if (!Number.isInteger(index) || index < 0 || index >= items.length) return failure('NoGift', CODES.NoGift);
        if ((got & GOT.Items) || (lines & 2 ** index)) return failure('Gone', CODES.Gone);
        pendingItems = [items[index]];
        lines |= 2 ** index;
        if (lines === 2 ** items.length - 1) nextGot |= GOT.Items;
      } else {
        pendingItems = (got & GOT.Items) ? [] : items.filter((_, i) => !(lines & 2 ** i));
        paidCopper = (got & GOT.Copper) ? 0 : (mail.copper ?? 0);
        paidGold = (got & GOT.Gold) ? 0 : (mail.gold ?? 0);
        nextGot |= required;
        lines = 2 ** items.length - 1;
      }
      if (!validAmount(paidCopper) || !validAmount(paidGold)
        || copper > MAX_BALANCE - paidCopper || gold > MAX_BALANCE - paidGold) return failure('MoneyFull', CODES.MoneyFull);
      copper += paidCopper; gold += paidGold;
      plans.push({ mail, required, pendingItems, got: nextGot, lines });
    }
    const pendingItems = plans.flatMap(p => p.pendingItems);
    const copperBefore = r.copper ?? 0;
    let walletBase = r.wallet;
    if (walletBase == null && pendingItems.length > 0) {
      // Match inventory.init's actual missing-wallet defaults without mutating r.
      const defaults = {};
      inventory.init(defaults);
      walletBase = defaults.wallet;
    }
    const goldBefore = walletBase?.gold ?? 0;
    if ((copper > 0 && (!validAmount(copperBefore, MAX_BALANCE) || copperBefore > MAX_BALANCE - copper))
      || (gold > 0 && (!validAmount(goldBefore, MAX_BALANCE) || goldBefore > MAX_BALANCE - gold))) {
      return failure('MoneyFull', 4);
    }
    const restoreRole = remember(r, ['inventory', 'wallet', 'copper']);
    const restoreMails = plans.map(p => remember(p.mail, ['got', 'gotLines', 'flags', 'claimed', 'read']));
    try {
      inventory.transaction(r, tx => {
        // The full item batch is preflighted on tx's private inventory clone.
        // Do not touch live money or claim markers until EVERY grant succeeds.
        for (const item of pendingItems) tx.grant(item.id, item.count);
        if (copper > 0) r.copper = copperBefore + copper;
        if (gold > 0) r.wallet = { locked: 0, ...walletBase, gold: goldBefore + gold };
        for (const p of plans) {
          const { mail, required } = p;
          mail.got = p.got;
          mail.gotLines = p.lines;
          mail.read = true;
          mail.flags = mailFlags(mail) | FLAGS.Read;
          if ((p.got & required) === required) {
            mail.flags |= FLAGS.Claimed;
            mail.claimed = Date.now();
          }
        }
        // No await: the wrapper commits inventory and marks dirty after this
        // callback; both that save and the mail save see the completed claim.
      });
      save();
    } catch (error) {
      restoreRole();
      for (const restore of restoreMails) restore();
      if (error instanceof inventoryModule.TransactionAborted && error.message.includes('grant failed')) return failure('BagFull', 3);
      throw error;
    }
    inventory.snapshot(ws);
    send(ws, 112, w => w.u8(0).str(`Đã nhận quà từ ${plans.length} thư.`));
    return { success: true, code: CODES.OK, mail: plans[0].mail, done: plans.length };
  }

  function claim(ws, mailId) { return claimBatch(ws, [{ id: mailId }]); }

  function deleteMail(ws, mailId, confirm = 0) {
    const r = ws.role;
    const idx = r.mailbox?.findIndex(m => m.id === mailId) ?? -1;
    if (idx === -1) return false;
    const mail = r.mailbox[idx];
    if (giftMask(mail) && !fullyClaimed(mail) && confirm !== 1) return failure('NeedConfirm', 5);
    const before = r.mailbox.slice();
    try { r.mailbox.splice(idx, 1); save(); }
    catch (error) { r.mailbox.splice(0, r.mailbox.length, ...before); throw error; }
    return true;
  }

  function mailFlags(mail) {
    return (mail.flags || 0) | (mail.read ? FLAGS.Read : 0)
      | (giftMask(mail) ? FLAGS.Gift : 0) | (fullyClaimed(mail) ? FLAGS.Claimed : 0);
  }

  function counters(ws) {
    const box = ws.role.mailbox || [];
    return { total: Math.min(65535, box.length),
      unread: Math.min(65535, box.filter(m => !(mailFlags(m) & FLAGS.Read)).length),
      gifts: Math.min(65535, box.filter(m => giftMask(m) && !fullyClaimed(m)).length) };
  }

  function summary(ws, rows = 8) {
    const c = counters(ws);
    send(ws, 2420, w => w.u16(c.total).u16(c.unread).u16(c.gifts)
      .u8(c.unread || c.gifts ? 1 : 0).u8(rows).u16(Math.max(100, c.total)));
  }

  function times(mail) {
    const at = Math.floor(mail.time / 1000);
    // Client renders exp=0 as expired. Phase 1b uses the agreed local 30-day TTL.
    return { at, exp: at + TTL_SECONDS };
  }

  function writeRow(w, mail) {
    const { at, exp } = times(mail);
    w.i32(mail.id).u8(mailFlags(mail)).str(mail.sender || '').str(mail.title || '')
      .u32(at).u32(exp).i32(mail.items?.[0]?.id || 0);
  }

  function detail(ws, mail) {
    const { at, exp } = times(mail), items = mail.items || [];
    if (items.length > MAX_ITEMS) return false;
    const got = receivedMask(mail), complete = fullyClaimed(mail);
    const lines = complete || (got & GOT.Items) ? 2 ** items.length - 1 : (mail.gotLines || 0);
    send(ws, 2422, w => {
      w.i32(mail.id).u8(mailFlags(mail)).str(mail.sender || '').str(mail.title || '').str(mail.content || '')
        .u32(at).u32(exp).f64(mail.copper || 0).i32(mail.gold || 0).i32(0).f64(0)
        .u8(complete ? got | giftMask(mail) : got).u8(items.length);
      // System grants use inventory's default bound items (writeInstance's
      // missing-bind default is 1). Keep the preview consistent with the grant.
      for (const item of items) w.i32(item.id).i32(item.count).u8(1);
      // Fixed tail: zhenqi, instanceCount, hoursCount MUST precede gotLines.
      w.i32(0).u8(0).u8(0).u16(lines);
    });
    return true;
  }

  function result(ws, op, code, mailId = 0, done = 0, row = 0) {
    const c = counters(ws);
    // Protocol assumptions: left = mailbox count; row = changed mail flags,
    // or zero for batch operations. These meanings have no original-server capture.
    send(ws, 2424, w => w.u8(op).u8(code).i32(mailId).u16(done).u16(c.total)
      .u16(c.total).u16(c.unread).u16(c.gifts).u8(row));
  }

  function removeBatch(ws, ids, confirm) {
    const box = ws.role.mailbox || [];
    if (!ids.length) return failure('Nothing', CODES.Nothing);
    if (ids.length > MAX_BATCH) return failure('Busy', CODES.Busy);
    const selected = ids.map(id => box.find(m => m.id === id));
    if (selected.some(m => !m)) return failure('Gone', CODES.Gone);
    if (confirm !== 1 && selected.some(m => giftMask(m) && !fullyClaimed(m))) return failure('NeedConfirm', CODES.NeedConfirm);
    const before = box.slice(), set = new Set(selected);
    try { box.splice(0, box.length, ...box.filter(m => !set.has(m))); save(); }
    catch (error) { box.splice(0, box.length, ...before); throw error; }
    return { success: true, code: CODES.OK, done: selected.length };
  }

  function handle(ws, id, b) {
    if (id < 2400 || id > 2409) return false;
    const op = [0, 5, 1, 2, 3, 4, 6, 7, 8, 9][id - 2400];
    const sizes = { 2400: 3, 2401: 4, 2402: 4, 2403: 0, 2404: 5, 2405: 0, 2406: 5, 2407: 0 };
    // Parse and validate the entire request before changing state. No partial batches.
    if (!Buffer.isBuffer(b) || (sizes[id] !== undefined && b.length !== sizes[id])) {
      result(ws, op, CODES.Nothing); return true;
    }
    let ids;
    if (id === 2408 || id === 2409) {
      const start = id === 2408 ? 1 : 2;
      if (b.length < start || b.length !== start + b[start - 1] * 4) { result(ws, op, CODES.Nothing); return true; }
      if (b[start - 1] > MAX_BATCH) { result(ws, op, CODES.Busy); return true; }
      ids = [...new Set(Array.from({ length: b[start - 1] }, (_, i) => b.readInt32BE(start + i * 4)))];
    }
    if ((id === 2404 && b[4] > 1) || (id === 2409 && b[0] > 1)) { result(ws, op, CODES.Nothing); return true; }
    const box = ws.role.mailbox || [];
    if (id === 2400) {
      // Pages are 1-based. Bound rows to protect the u16 frame length, even
      // with maximum UTF-8 title/sender text. The shipped UI requests 8.
      const rows = Math.min(MAX_BATCH, Math.max(1, b[2] || 8));
      const pages = Math.min(65535, Math.max(1, Math.ceil(box.length / rows)));
      const page = Math.min(pages, Math.max(1, b.readUInt16BE(0)));
      const entries = box.slice((page - 1) * rows, page * rows), c = counters(ws);
      summary(ws, rows);
      send(ws, 2421, w => {
        w.u16(page).u16(pages).u16(c.total).u16(c.unread).u16(c.gifts).u8(entries.length);
        for (const mail of entries) writeRow(w, mail);
      });
      return true;
    }
    if (id === 2401) {
      const mailId = b.readInt32BE(0), mail = box.find(m => m.id === mailId);
      if (!mail) result(ws, op, CODES.Gone, mailId);
      else if ((mail.items?.length || 0) > MAX_ITEMS) result(ws, op, CODES.Busy, mailId);
      else { read(ws, mailId); detail(ws, mail); result(ws, op, CODES.OK, mailId, 1, mailFlags(mail)); }
      return true;
    }
    if (id === 2407) {
      const selected = box.filter(m => !(mailFlags(m) & FLAGS.Read));
      if (!selected.length) result(ws, op, CODES.Nothing);
      else if (selected.length > MAX_BATCH) result(ws, op, CODES.Busy);
      else {
        const restore = selected.map(m => remember(m, ['read', 'flags']));
        try { for (const mail of selected) { mail.read = true; mail.flags = mailFlags(mail); } save(); }
        catch (error) { for (const undo of restore) undo(); throw error; }
        result(ws, op, CODES.OK, 0, selected.length);
      }
      return true;
    }
    let outcome, mailId = 0, changed;
    if (id === 2402 || id === 2406) {
      mailId = b.readInt32BE(0);
      outcome = id === 2402 ? claim(ws, mailId) : claimBatch(ws, [{ id: mailId, index: b[4] }]);
      changed = outcome.mail;
    } else if (id === 2403 || id === 2408) {
      const selected = id === 2403 ? box.filter(m => giftMask(m) && !fullyClaimed(m)).map(m => m.id) : ids;
      outcome = claimBatch(ws, selected.map(id => ({ id })));
    } else if (id === 2404) {
      mailId = b.readInt32BE(0); changed = box.find(m => m.id === mailId);
      const deleted = deleteMail(ws, mailId, b[4]);
      outcome = deleted === true ? { success: true, code: CODES.OK, done: 1 } : deleted || failure('Gone', CODES.Gone);
    } else {
      // DeleteRead has no confirmation field: atomically refuse unclaimed
      // read gifts with NeedConfirm, matching the single-delete safeguard.
      outcome = removeBatch(ws, id === 2405 ? box.filter(m => mailFlags(m) & FLAGS.Read).map(m => m.id) : ids, id === 2409 ? b[0] : 0);
    }
    result(ws, op, outcome.code, mailId, outcome.success ? outcome.done : 0,
      outcome.success && changed ? mailFlags(changed) : 0);
    return true;
  }

  return { init, sendMail, broadcastSystemMail, list, read, claim, deleteMail, handle };
};
