// Client C355 toggles sitting; S116 LOOK_SIT (7 with avatar 10117) drives sitting pose + cyan aura.
module.exports = function ({ send, world, auto, allowed, notice, mounts, activity, reward, sheet, self, resources, save }) {
  function sync(ws) {
    if (!ws.entity) return;
    const peers = new Set(world.observers(ws.entity));
    peers.add(ws);
    for (const peer of peers) send(peer, 116, w => {
      w.u32(ws.role.id);
      require('./appearance.cjs').write(w, ws.role);
    });
  }

  function start(ws) {
    if (!ws?.ready || !ws?.entity || !ws?.role) return false;
    if (ws.role.meditating) return true;
    if (typeof allowed === 'function' && !allowed(ws)) return false;
    auto?.stop?.(ws);
    ws.role.meditating = true;
    ws.role.meditateTick = Date.now();
    if (ws.role.mounts?.rideId) {
      if (mounts?.handle) mounts.handle(ws, 352, Buffer.alloc(0));
      else ws.role.mounts.rideId = 0;
    }
    sync(ws);
    notice?.(ws, 'Bắt đầu ngồi thiền tu luyện.');
    return true;
  }

  function stop(ws) {
    if (!ws?.role?.meditating) return;
    delete ws.role.meditating;
    delete ws.role.meditateTick;
    sync(ws);
  }

  function recordAction(ws) {
    if (!ws) return;
    ws.lastActionTime = Date.now();
    if (ws.role?.meditating) {
      stop(ws);
    }
  }

  function handle(ws, id, b) {
    if (id !== 355) return false;
    if (b.length) throw Error('meditation length');
    if (!ws.ready || !ws.entity) return true;
    ws.lastActionTime = Date.now();
    if (ws.role.meditating) { stop(ws); return true; }
    if (typeof allowed === 'function' && !allowed(ws)) { notice?.(ws, 'Không thể ngồi thiền lúc này.'); return true; }
    start(ws);
    return true;
  }

  function tick(ws) {
    if (!ws?.ready || !ws?.role || !ws?.entity) return;
    ws.lastActionTime ||= Date.now();

    if (ws.role.meditating) {
      if (typeof allowed === 'function' && !allowed(ws)) {
        stop(ws);
        return;
      }
      ws.role.meditateTick ||= Date.now();
      const now = Date.now();
      if (now - ws.role.meditateTick >= 5000) {
        ws.role.meditateTick = now;
        const level = ws.role.level || 1;
        let exp = Math.max(10, level * 20);
        let zhenqi = Math.max(5, 10 + level * 2);
        if (activity?.getX2Status?.().state === 1) {
          exp *= 2;
          zhenqi *= 2;
        }
        const levelUp = reward ? reward(ws.role, exp, 0) : 0;
        ws.role.zhenqi ||= { now: 1000, max: 1000000 };
        ws.role.zhenqi.now = Math.min(ws.role.zhenqi.max, ws.role.zhenqi.now + zhenqi);
        send?.(ws, 751, w => w.i32(ws.role.zhenqi.now).i32(ws.role.zhenqi.max).u8(0).u16(0).u8(0));
        notice?.(ws, `Ngồi thiền nhận được +${exp} EXP, +${zhenqi} Chân khí.`);
        if (levelUp > 0) {
          sheet?.(ws);
          self?.(ws);
          notice?.(ws, `Chúc mừng bạn đã thăng lên cấp ${ws.role.level}!`);
        } else {
          resources?.(ws);
        }
        save?.();
      }
    } else {
      const isAutoRunning = auto?.isRunning ? auto.isRunning(ws) : !!ws.auto;
      const now = Date.now();
      if (!isAutoRunning && (now - ws.lastActionTime >= 15000)) {
        if (typeof allowed !== 'function' || allowed(ws)) {
          start(ws);
        }
      }
    }
  }

  return { handle, stop, start, sync, recordAction, tick };
};
