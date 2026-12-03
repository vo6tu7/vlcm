module.exports = function ({ send, clients, save, transfer, reward, inventory, notice,
  scenes = new Map(), team = () => null, revive = () => false, onRevive = () => {}, now = Date.now,
  timeLimitMs = 30 * 60 * 1000 }) {
  // 5 Canonical Instances from tmp-vcm-data/vcm-tables/instance-table.json
  const INSTANCES = {
    1: { id: 1, name: 'Liên Trảm', sceneId: 20198, levelLow: 15, enterCountLimit: 3, expReward: 15000, copperReward: 5000, itemReward: 2010 },
    2: { id: 2, name: 'Thiên Quan', sceneId: 20201, levelLow: 20, enterCountLimit: 3, expReward: 30000, copperReward: 10000, itemReward: 2011 },
    3: { id: 3, name: 'Doanh Trại', sceneId: 20202, levelLow: 25, enterCountLimit: 3, expReward: 50000, copperReward: 15000, itemReward: 2012 },
    6: { id: 6, name: 'Mê Cung Trận', sceneId: 20177, levelLow: 40, enterCountLimit: 2, expReward: 100000, copperReward: 25000, itemReward: 2013 },
    13: { id: 13, name: 'Tàng Kinh Các', sceneId: 20208, levelLow: 60, enterCountLimit: 2, expReward: 250000, copperReward: 50000, itemReward: 2013 },
  };

  function init(r) {
    r.instances ||= {};
    const today = new Date().toISOString().slice(0, 10);
    if (r.instances.date !== today) {
      r.instances = { date: today, counts: {} };
    }
    r.instances.counts ||= {};
  }

  function list(ws) {
    const r = ws.role;
    init(r);
    return Object.values(INSTANCES).map(inst => ({
      id: inst.id,
      name: inst.name,
      sceneId: inst.sceneId,
      levelLow: inst.levelLow,
      limit: inst.enterCountLimit,
      entered: r.instances.counts[inst.id] || 0,
      available: (r.instances.counts[inst.id] || 0) < inst.enterCountLimit && r.level >= inst.levelLow,
    }));
  }

  function enter(ws, instanceId) {
    const r = ws.role;
    init(r);
    const inst = INSTANCES[instanceId];
    if (!inst) return { ok: false, msg: 'Phó bản không tồn tại.' };
    if (r.activeInstance || r.instanceReturn) return { ok: false, msg: 'Bạn đang có phiên phó bản chưa kết thúc.' };
    if (r.level < inst.levelLow) return { ok: false, msg: `Cấp độ chưa đủ (yêu cầu cấp ${inst.levelLow}).` };
    const count = r.instances.counts[inst.id] || 0;
    if (count >= inst.enterCountLimit) return { ok: false, msg: 'Đã hết số lượt tham gia phó bản hôm nay.' };

    const returnTo = { scene: r.scene, x: r.x, y: r.y };
    try {
      if (typeof transfer !== 'function' || transfer(ws, inst.sceneId) !== true) throw Error('transfer failed');
    } catch {
      return { ok: false, msg: 'Không thể dịch chuyển vào phó bản lúc này.' };
    }
    r.instances.counts[inst.id] = count + 1;
    r.activeInstance = { id: inst.id, startedAt: now(), returnTo };
    save();
    notice(ws, `Đã tiến vào phó bản ${inst.name}!`);
    return { ok: true, instance: inst };
  }

  function complete(ws) {
    const r = ws.role;
    if (!r.activeInstance) return { ok: false, msg: 'Hiện không ở trong phó bản.' };
    const inst = INSTANCES[r.activeInstance.id];
    if (!inst || !r.activeInstance.returnTo) return { ok: false, msg: 'Phiên phó bản không hợp lệ.' };
    if (now() - r.activeInstance.startedAt >= timeLimitMs) return { ok: false, msg: 'Phó bản đã hết thời gian, không thể nhận thưởng.' };
    const keys = ['exp', 'copper', 'level', 'free', 'activeInstance', 'instanceReturn'];
    const before = keys.map(key => Object.getOwnPropertyDescriptor(r, key));
    try {
      const draft = structuredClone(r);
      inventory.transaction(r, tx => {
        if (inst.itemReward) tx.grant(inst.itemReward, 1);
        reward(draft, inst.expReward, inst.copperReward);
        if (!Number.isSafeInteger(draft.copper) || draft.copper < 0) throw Error('Vượt giới hạn tiền đồng.');
        for (const key of ['exp', 'copper', 'level', 'free']) if (Object.hasOwn(draft, key)) r[key] = draft[key];
        r.instanceReturn = structuredClone(r.activeInstance.returnTo);
        delete r.activeInstance;
        // inventory.transaction commits the bag and saves only after this sync callback.
      });
    } catch (error) {
      keys.forEach((key, index) => {
        if (before[index]) Object.defineProperty(r, key, before[index]);
        else delete r[key];
      });
      const msg = error.code === 'TRANSACTION_ABORTED' ? 'Túi đồ đã đầy; hãy dọn túi rồi nhận thưởng lại.' : error.message;
      notice(ws, msg);
      return { ok: false, msg };
    }
    inventory.snapshot(ws);
    const returned = leave(ws);
    notice(ws, `Vượt ải phó bản ${inst.name} thành công! +${inst.expReward} EXP, +${inst.copperReward} đồng.`);
    return returned.ok ? { ok: true } : { ...returned, claimed: true };
  }

  function leave(ws) {
    const r = ws.role, point = r.activeInstance?.returnTo || r.instanceReturn;
    if (!point) return { ok: false, msg: 'Hiện không ở trong phó bản.' };
    try {
      if (typeof transfer !== 'function' || transfer(ws, point.scene, { x: point.x, y: point.y }) !== true) throw Error('transfer failed');
    } catch {
      return { ok: false, msg: 'Chưa thể trở về vị trí cũ; hãy thử thoát lại.' };
    }
    delete r.activeInstance;
    delete r.instanceReturn;
    save();
    return { ok: true };
  }

  function onDisconnect(ws) {
    const r = ws?.role;
    if (!r || (!r.activeInstance && !r.instanceReturn)) return;
    const point = r.activeInstance?.returnTo || r.instanceReturn;
    if (point) Object.assign(r, point);
    delete r.activeInstance;
    delete r.instanceReturn;
    save();
  }

  // A persisted run belongs to an old connection, never to a newly logged-in socket.
  function onLogin(ws) { onDisconnect(ws); }

  const api = { init, list, enter, complete, leave, onDisconnect, onLogin, definitions: INSTANCES };
  const wire = require('./instance-handler.cjs')({ send, clients, save, transfer, inventory,
    scenes, team, revive, onRevive, now, timeLimitMs, manager: api });
  for (const method of ['enter', 'complete', 'leave']) {
    const operation = api[method];
    api[method] = (ws, ...args) => {
      const result = operation(ws, ...args);
      if (result.ok || result.claimed) wire.snapshot(ws);
      return result;
    };
  }
  api.onDisconnect = ws => { wire.onDisconnect(ws); onDisconnect(ws); };
  return Object.assign(api, { handle: wire.handle, snapshot: wire.snapshot, tick: wire.tick, death: wire.death });
};
