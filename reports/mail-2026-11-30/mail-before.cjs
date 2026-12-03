const inventoryModule = require('./inventory.cjs');
const goods = new Set(inventoryModule.itemDefinitions.map(item => item.id));
const MAX_ATTACHMENT_VALUE = 0x7fffffff;
const MAX_BALANCE = Number.MAX_SAFE_INTEGER;
const FLAGS = Object.freeze({ Read: 1, Gift: 2, Claimed: 4, System: 8, Pinned: 16 });
const GOT = Object.freeze({ Items: 1, Copper: 2, Gold: 4, Locked: 8, Exp: 16, Zhenqi: 32 });

module.exports = function ({ send, clients, roles, save, inventory }) {
  function init(r) {
    r.mailbox ||= [];
  }

  function validAmount(value, max = MAX_ATTACHMENT_VALUE) {
    return Number.isSafeInteger(value) && value >= 0 && value <= max;
  }

  function validateItems(items) {
    if (!Array.isArray(items)) throw new Error('Invalid mail items: expected an array');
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
    mail.read = true;
    save();
    return mail;
  }

  function claim(ws, mailId) {
    const r = ws.role;
    const mail = r.mailbox?.find(m => m.id === mailId);
    if (!mail || fullyClaimed(mail)) return failure('Gone', 1);
    const items = mail.items || [], required = giftMask(mail), got = receivedMask(mail);
    const lines = mail.gotLines || 0;
    const pendingItems = (got & GOT.Items) ? [] : items.filter((_, index) => !(index < 16 && (lines & 2 ** index)));
    const copper = (got & GOT.Copper) ? 0 : (mail.copper ?? 0);
    const gold = (got & GOT.Gold) ? 0 : (mail.gold ?? 0);
    if (!validAmount(copper) || !validAmount(gold)) return failure('MoneyFull', 4);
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
    const restoreMail = remember(mail, ['got', 'gotLines', 'flags', 'claimed', 'read']);
    try {
      inventory.transaction(r, tx => {
        // The full item batch is preflighted on tx's private inventory clone.
        // Do not touch live money or claim markers until EVERY grant succeeds.
        for (const item of pendingItems) tx.grant(item.id, item.count);
        if (copper > 0) r.copper = copperBefore + copper;
        if (gold > 0) r.wallet = { locked: 0, ...walletBase, gold: goldBefore + gold };
        mail.got = got | required;
        if (items.length <= 16) mail.gotLines = 2 ** items.length - 1;
        mail.flags = (mail.flags || 0) | FLAGS.Read | FLAGS.Claimed | (required ? FLAGS.Gift : 0);
        mail.claimed = Date.now();
        mail.read = true;
        // No await: the wrapper commits inventory and marks dirty after this
        // callback; both that save and the mail save see the completed claim.
      });
      save();
    } catch (error) {
      restoreRole();
      restoreMail();
      if (error instanceof inventoryModule.TransactionAborted && error.message.includes('grant failed')) return failure('BagFull', 3);
      throw error;
    }
    inventory.snapshot(ws);
    send(ws, 112, w => w.u8(0).str(`Đã nhận quà từ thư: ${mail.title}`));
    return { success: true, code: 0, mail };
  }

  function deleteMail(ws, mailId, confirm = 0) {
    const r = ws.role;
    const idx = r.mailbox?.findIndex(m => m.id === mailId) ?? -1;
    if (idx === -1) return false;
    const mail = r.mailbox[idx];
    if (giftMask(mail) && !fullyClaimed(mail) && confirm !== 1) return failure('NeedConfirm', 5);
    r.mailbox.splice(idx, 1);
    save();
    return true;
  }

  return { init, sendMail, broadcastSystemMail, list, read, claim, deleteMail };
};
