// The client sends future Walk(10061) chunks (up to 120 steps), not a report
// that the destination has been reached. Tiles are 25 pixels and speed is px/s
// (chunk-RULH24N7 sendRouteChunk/walkOrigin; chunk-VQU7IAVJ stepPath).
const TILE_PIXELS = 25;
const DX = [-1, 0, 1, 1, 1, 0, -1, -1];
const DY = [-1, -1, -1, 0, 1, 1, 1, 0];

class Ground {
  constructor({ collision, speed = () => 150, move = () => {}, allowed = () => true,
    now = Date.now, latencyMs = 250, maxQueuedSteps = 240 }) {
    Object.assign(this, { collision, speed, move, allowed, now, latencyMs, maxQueuedSteps });
    this.routes = new WeakMap();
  }

  reset(ws) { this.routes.delete(ws); }

  remaining(ws) {
    // Do not tick here: world.move may request this while notifying a new
    // observer from inside tick's move callback.
    const state = this.routes.get(ws), role = ws.role;
    if (!state?.queue.length || !role || state.scene !== role.scene || state.x !== role.x || state.y !== role.y) return null;
    // EntityWalk's client decoder accepts a u8 step count (unlike the incoming
    // 120-step chunk limit). Include the whole bounded route so a late observer
    // does not stop animating before an already queued chunk extension.
    const count = Math.min(255, state.queue.length), body = Buffer.alloc(6 + Math.ceil(count / 2));
    body.writeInt16BE(state.x, 0); body.writeInt16BE(state.y, 2); body[4] = count;
    let x = state.x, y = state.y;
    for (let i = 0; i < count; i++) {
      const point = state.queue[i], direction = DX.findIndex((dx, index) => x + dx === point.x && y + DY[index] === point.y);
      if (direction < 0) return null;
      body[5 + (i >> 1)] |= direction << (i % 2 ? 0 : 4);
      x = point.x; y = point.y;
    }
    return { body, speed: state.speed };
  }

  movementSpeed(ws) {
    const value = Number(this.speed(ws));
    return Number.isFinite(value) && value > 0 ? value : 0;
  }

  state(ws, time) {
    const r = ws.role;
    let state = this.routes.get(ws);
    // Jump landing, knockback, respawn and map travel may change authority
    // outside this module. Never replay the route from the previous position.
    if (!state || state.scene !== r.scene || state.x !== r.x || state.y !== r.y) {
      state = { scene: r.scene, x: r.x, y: r.y, speed: this.movementSpeed(ws),
        queue: [], history: [], at: time };
      this.routes.set(ws, state);
    }
    return state;
  }

  tick(ws) {
    if (!ws.role) return { moved: false, stopped: false };
    const time = this.now(), state = this.state(ws, time);
    const speed = this.movementSpeed(ws);
    if (!this.allowed(ws) || !speed) {
      const stopped = state.queue.length > 0;
      state.queue = []; state.history = []; state.at = time; state.speed = speed;
      return { moved: false, stopped };
    }
    let moved = false;
    while (state.queue.length && state.queue[0].at <= time + 1e-7) {
      const point = state.queue.shift();
      state.history.push({ x: state.x, y: state.y, at: point.at });
      state.x = point.x; state.y = point.y; state.at = point.at;
      ws.role.x = point.x; ws.role.y = point.y;
      // Authority is updated before the observer/persistence notification.
      this.move(ws, point.x, point.y);
      moved = true;
    }
    state.history = state.history.filter(point => point.at >= time - this.latencyMs).slice(-8);
    if (state.queue.length && speed !== state.speed) {
      // Retain the fraction already traversed in the current segment. In
      // particular dismounting or a slow debuff must not keep mount speed.
      const first = state.queue[0];
      let at = time + Math.max(0, first.at - time) * state.speed / speed;
      first.at = at;
      for (let i = 1; i < state.queue.length; i++) {
        const previous = state.queue[i - 1], point = state.queue[i];
        at += this.duration(previous.x, previous.y, point.x, point.y, speed);
        point.at = at;
      }
    }
    state.speed = speed;
    return { moved, stopped: false };
  }

  duration(x, y, nx, ny, speed) {
    return Math.hypot(nx - x, ny - y) * TILE_PIXELS * 1000 / speed;
  }

  origin(state, x, y, time, grid, append) {
    if (state.x === x && state.y === y) return [];
    const index = state.queue.findIndex(point => point.x === x && point.y === y);
    if (index >= 0) {
      const point = state.queue[index];
      // Stop and a reroute may finish the client's next waypoint. A normal
      // chunk extension is rooted at the previous chunk's future endpoint
      // (the client sends it with ten waypoints still ahead).
      const nextStepMs = TILE_PIXELS * Math.SQRT2 * 1000 / state.speed;
      if ((append && index === state.queue.length - 1) || point.at <= time + this.latencyMs + nextStepMs) {
        return state.queue.slice(0, index + 1).map(point => ({ ...point }));
      }
    }
    // A delayed Stop can refer to a tile just passed by the server. Allow a
    // short retrace only along the recent validated route, charging travel
    // time for every step instead of instantly rewinding the coordinates.
    let px = state.x, py = state.y, at = time;
    const prefix = [];
    for (let i = state.history.length - 1; i >= 0; i--) {
      const point = state.history[i];
      if (point.at < time - this.latencyMs) break;
      if (point.x === px && point.y === py) continue;
      if (!grid.canStep(px, py, point.x, point.y)) break;
      at += this.duration(px, py, point.x, point.y, state.speed);
      prefix.push({ x: point.x, y: point.y, at });
      px = point.x; py = point.y;
      if (px === x && py === y) return prefix;
    }
    return null;
  }

  walk(ws, body) {
    if (!ws.role || !Buffer.isBuffer(body) || body.length < 6) return { ok: false, reason: 'packet' };
    const count = body[4];
    if (!count || count > 120 || body.length !== 6 + Math.ceil(count / 2)) return { ok: false, reason: 'packet' };
    this.tick(ws);
    if (!this.allowed(ws) || !this.movementSpeed(ws)) return { ok: false, reason: 'blocked' };
    const time = this.now(), state = this.state(ws, time), grid = this.collision?.maps?.get(state.scene);
    if (!grid) return { ok: false, reason: 'terrain' };
    let x = body.readInt16BE(0), y = body.readInt16BE(2);
    if (grid.solid(x, y)) return { ok: false, reason: 'terrain' };
    const prefix = this.origin(state, x, y, time, grid, true);
    if (!prefix) return { ok: false, reason: 'origin' };
    if (prefix.length + count > this.maxQueuedSteps) return { ok: false, reason: 'queue' };
    const queue = prefix;
    let at = queue.length ? queue[queue.length - 1].at : time;
    for (let i = 0; i < count; i++) {
      const direction = (body[5 + (i >> 1)] >> (i % 2 ? 0 : 4)) & 15;
      if (direction > 7) return { ok: false, reason: 'direction' };
      const nx = x + DX[direction], ny = y + DY[direction];
      if (!grid.canStep(x, y, nx, ny)) return { ok: false, reason: 'terrain' };
      at += this.duration(x, y, nx, ny, state.speed);
      // Frequent steering can resend the same first segment. Preserve its
      // remaining time rather than restarting or granting fresh latency.
      if (i === 0 && !prefix.length && state.queue[0]?.x === nx && state.queue[0]?.y === ny) at = state.queue[0].at;
      queue.push({ x: nx, y: ny, at });
      x = nx; y = ny;
    }
    state.queue = queue;
    return { ok: true, x, y, duration: Math.max(0, Math.ceil(at - time)) };
  }

  stop(ws, body) {
    if (!ws.role || !Buffer.isBuffer(body) || body.length !== 5 || body[4] > 7) return { ok: false, reason: 'packet' };
    this.tick(ws);
    if (!this.allowed(ws) || !this.movementSpeed(ws)) return { ok: false, reason: 'blocked' };
    const time = this.now(), state = this.state(ws, time), grid = this.collision?.maps?.get(state.scene);
    if (!grid) return { ok: false, reason: 'terrain' };
    const x = body.readInt16BE(0), y = body.readInt16BE(2);
    if (grid.solid(x, y)) return { ok: false, reason: 'terrain' };
    const queue = this.origin(state, x, y, time, grid, false);
    if (!queue) return { ok: false, reason: 'origin' };
    state.queue = queue;
    return { ok: true, x, y, duration: queue.length ? Math.max(0, Math.ceil(queue[queue.length - 1].at - time)) : 0 };
  }
}

module.exports = { Ground, TILE_PIXELS };
