const http = require("http"),
  fs = require("fs"),
  path = require("path"),
  crypto = require("crypto");
const { WebSocketServer } = require("ws");
const ROOT = path.resolve(__dirname, "../.."),
  CDN = path.join(ROOT, "client/cdn-mct.tepaylink.vn/h5"),
  WEB = path.join(ROOT, "client/h5.mongchiton.vn");
const config = require("./config/index.cjs");
const { isAlive, canHandlePacket } = require('./gameplay/alive.cjs');
// Optional operator credential, separate from passwordless local game sessions.
// Without it, HTTP shutdown is disabled; OS signals still shut down gracefully.
const adminShutdownToken = process.env.ADMIN_SHUTDOWN_TOKEN || "";
const { Budget } = require("./network/budget.cjs");
const { Sessions } = require("./session/sessions.cjs");
const { metrics, health } = require("./monitoring/metrics.cjs");
let draining = false;
// Static asset fallback is a convenience, not a mirror: keep it to known asset
// types, bound the size, and bound how often it may hit the upstream CDN.
const FETCH_EXTENSIONS = new Set([
  ".js", ".json", ".css", ".html", ".png", ".jpg", ".jpeg", ".webp", ".avif",
  ".gif", ".svg", ".mp3", ".ogg", ".wav", ".woff2", ".vres", ".vdat", ".tse",
  ".swf", ".atlas", ".fnt", ".bin",
]);
const MAX_FETCH_BYTES = 8 * 1024 * 1024;
const MAX_FETCH_PER_MINUTE = 60;
let fetchWindowAt = 0, fetchWindowCount = 0;
function fetchAllowed() {
  const now = Date.now();
  if (now - fetchWindowAt > 60000) { fetchWindowAt = now; fetchWindowCount = 0; }
  return ++fetchWindowCount <= MAX_FETCH_PER_MINUTE;
}
// Static assets are served from memory with an ETag. Without this the 1.8 MB
// main.js was re-read and re-rewritten on every request, blocking the loop.
const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".json": "application/json",
  ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".avif": "image/avif", ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav", ".woff2": "font/woff2",
};
const REWRITE_EXTENSIONS = new Set([".html", ".js", ".css", ".json"]);
const ASSET_CACHE_MAX_BYTES = 64 * 1024 * 1024;
const ASSET_CACHE_MAX_ENTRY = 8 * 1024 * 1024;
const assetCache = new Map();
let assetCacheBytes = 0;
function readAsset(file) {
  const stat = fs.statSync(file);
  const ext = path.extname(file).toLowerCase();
  const cached = assetCache.get(file);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    assetCache.delete(file); assetCache.set(file, cached);
    return cached;
  }
  let body = fs.readFileSync(file);
  const rewritten = REWRITE_EXTENSIONS.has(ext);
  if (rewritten) body = Buffer.from(body.toString()
    .replaceAll("https://cdn-mct.tepaylink.vn/h5", "/cdn")
    .replaceAll("https://h5.mongchiton.vn", ""));
  const entry = {
    mtimeMs: stat.mtimeMs, size: stat.size, body, rewritten,
    type: MIME[ext] || "application/octet-stream",
    etag: 'W/"' + stat.size.toString(16) + "-" + Math.floor(stat.mtimeMs).toString(16) + '"',
  };
  if (cached) { assetCache.delete(file); assetCacheBytes -= cached.body.length; }
  if (body.length <= ASSET_CACHE_MAX_ENTRY) {
    assetCache.set(file, entry);
    assetCacheBytes += body.length;
    while (assetCacheBytes > ASSET_CACHE_MAX_BYTES && assetCache.size > 1) {
      const [oldest, value] = assetCache.entries().next().value;
      assetCache.delete(oldest);
      assetCacheBytes -= value.body.length;
    }
  }
  return entry;
}
const owners = new Map();
let sessions = new Sessions(config.sessionTtlMs, config.sessionLimit);
const clients = new Set();
let sqlStore;
const store = process.env.STATE_FILE || path.join(__dirname, "../storage/state.json");
let db = !process.env.MYSQL_URL && fs.existsSync(store)
  ? JSON.parse(fs.readFileSync(store))
  : { roles: [], next: 100001 };
const { Checkpoint } = require("./persistence/checkpoint.cjs");
const checkpoint = new Checkpoint(store, () => db, {
  intervalMs: config.saveIntervalMs,
  onError: (error) => { console.error("checkpoint", error.code || "failed"); },
});
function save() { checkpoint.dirty(); }
const scenes = new Map(
  fs.readdirSync(path.join(ROOT, "resolved-data/scene")).map((f) => {
    let s = JSON.parse(
      fs.readFileSync(path.join(ROOT, "resolved-data/scene", f)),
    );
    return [s.id, s];
  }),
);
const resourceFile = path.join(__dirname, "../config/resources.json");
const resourceConfig = () =>
  fs.existsSync(resourceFile)
    ? JSON.parse(fs.readFileSync(resourceFile))
    : undefined;
const sv = {
  state: "open",
  id: 1000,
  no: 1,
  name: "Local",
  label: "S1",
  status: 1,
  load: 1,
  recommended: true,
  url: "/choi/",
  game: "/choi/",
  http: "",
  ws: "/ws",
};
async function session(account) {
  let token = crypto.randomBytes(24).toString("hex");
  try { await sessions.set(token, account); } catch { return null; }
  return token;
}
const server = http.createServer(async (req, res) => {
  try {
    let u = new URL(req.url, "http://localhost"),
      p = u.pathname;
    function json(o, status = 200) {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(o));
    }
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      return res.end();
    }
    if (p === "/healthz") return json({ ...health(clients.size, draining), storage: { database: sqlStore ? "mysql" : "json", sessions: process.env.REDIS_URL ? "redis" : "memory" }, instances: world.instances.size, persistence: { dirtyRevision: checkpoint.revision, savedRevision: checkpoint.saved, error: checkpoint.lastError } }, draining || checkpoint.lastError ? 503 : 200);
    if (draining) return json({ ok: false, error: "unavailable" }, 503);
    if (p.endsWith("vlcm.client.json"))
      return json({
        api: "/api",
        assets: "/cdn",
        portal: "/",
        game: "/choi/",
        version: "7c1bebf98598",
        ws: "/ws",
        frameOrigins: [],
      });
    if (p.startsWith("/api/") || p.startsWith("/lapi/")) {
      if (req.method === "GET") {
        if (p.endsWith("/servers"))
          return json({ ok: true, servers: [sv], last: 1000 });
        if (p.endsWith("/wallet"))
          return json({ ok: true, enabled: false, wallet: { tpoint: 0 } });
        return json({ ok: false, error: "method" }, 405);
      }
      let raw = "";
      for await (const c of req) {
        raw += c;
        if (raw.length > 65536) return json({ ok: false }, 413);
      }
      if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);
      let b;
      try { b = raw ? JSON.parse(raw) : {}; } catch { return json({ ok: false, error: "json" }, 400); }
      if (!b || typeof b !== "object" || Array.isArray(b)) return json({ ok: false }, 400);
      if (p === "/api/admin/shutdown" || p === "/lapi/admin/shutdown") {
        if (!adminShutdownToken) return json({ ok: false, error: "disabled" }, 404);
        const supplied = Buffer.from(req.headers.authorization || "");
        const expected = Buffer.from("Bearer " + adminShutdownToken);
        if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
          return json({ ok: false, error: "forbidden" }, 403);
        }
        setTimeout(shutdown, 10);
        return json({ ok: true });
      }
      const bearerToken = (req.headers.authorization || "").startsWith("Bearer ")
        ? req.headers.authorization.slice(7) : undefined;
      if (p.endsWith("/logout") || p.endsWith("/forget")) {
        // Header wins over the body token: a stale body token must not revoke
        // another live session. Revocation is exact-token and closes its socket.
        const target = bearerToken || (typeof b.token === "string" ? b.token : undefined);
        const owner = await sessions.get(target);
        if (!owner) return json({ ok: false, error: "session" }, 401);
        await sessions.delete(target);
        for (const peer of clients) if (peer.sessionToken === target) peer.close(1008, "Logged out");
        return json({ ok: true });
      }
      let a = await sessions.get(
        b.token || bearerToken,
      );

      if (p.endsWith("/login")) {
        a = b.ticket ? await sessions.get(b.ticket) : b.account;
        if (typeof a !== "string" || !a.trim() || a.length > 128) return json({ ok: false, error: "account" }, 400);
        let token = await session(a);
        if (!token) return json({ ok: false, error: "capacity" }, 429);
        return json({
          ok: true,
          res: resourceConfig(),
          token,
          session: token,
          account: a,
          channels: [sv],
          servers: [sv],
          roles: db.roles.filter((r) => r.account === a && !r.deleted),
          roleDelete: true,
          channel: 1000,
          server: 1000,
          ws: "/ws",
        });
      }
      if (p.endsWith("/servers"))
        return json({ ok: true, servers: [sv], last: 1000 });
      if (!a && !p.endsWith("/random-name")) return json({ ok: false, error: "session" }, 401);
      if (p.endsWith("/ticket")) {
        const ticket = await session(a);
        if (!ticket) return json({ ok: false, error: "capacity" }, 429);
        return json({ ok: true, ticket, server: sv });
      }
      if (p.endsWith("/role/list"))
        return json({
          ok: true,
          roleDelete: true,
          roles: db.roles.filter((r) => r.account === (a || "local") && !r.deleted),
        });
      if (p.endsWith("/random-name"))
        return json({ ok: true, name: "Thiếu Hiệp" + db.next });
      if (p.endsWith("/role/create")) {
        // A blank or duplicated name breaks chat targeting, quests and mail; an
        // unknown party leaves the character without its starter skill.
        const name = String(b.name ?? "").trim().slice(0, 24);
        if (!name) return json({ ok: false, error: "name" }, 400);
        if (db.roles.some((r) => !r.deleted && r.name.toLowerCase() === name.toLowerCase()))
          return json({ ok: false, error: "name taken" }, 409);
        const party = b.party == null ? 1 : Number(b.party);
        if (!Number.isInteger(party) || party < 1 || party > 4)
          return json({ ok: false, error: "party" }, 400);
        const head = b.head == null ? 10 : Number(b.head);
        if (!Number.isInteger(head) || head < 10 || head > 39)
          return json({ ok: false, error: "head" }, 400);
        let role = {
          id: db.next++,
          name,
          party,
          head,
          sex: 0,
          body: 158,
          level: 1,
          scene: 20001,
          x: 85,
          y: 92,
          account: a || "local",
        };
        db.roles.push(role);
        save();
        await checkpoint.flush();
        return json({
          ok: true,
          role,
          roleDelete: true,
          roles: db.roles.filter((r) => r.account === role.account && !r.deleted),
        });
      }
      if (p.endsWith("/role/delete")) {
        const roleId = Number(b.roleId);
        const role = db.roles.find((r) => r.id === roleId && r.account === (a || "local"));
        if (!role) return json({ ok: false, error: "Không tìm thấy nhân vật" }, 404);
        role.deleted = true;
        role.deletedAt = Date.now();
        save();
        await checkpoint.flush();
        return json({ ok: true });
      }
      if (p.endsWith("/role/deleted")) {
        const deletedRoles = db.roles.filter((r) => r.account === (a || "local") && r.deleted);
        return json({ ok: true, roles: deletedRoles });
      }
      if (p.endsWith("/role/restore")) {
        const roleId = Number(b.roleId);
        const role = db.roles.find((r) => r.id === roleId && r.account === (a || "local") && r.deleted);
        if (!role) return json({ ok: false, error: "Không tìm thấy nhân vật để khôi phục" }, 404);
        role.deleted = false;
        delete role.deletedAt;
        save();
        await checkpoint.flush();
        return json({ ok: true });
      }
      if (p.endsWith("/channel/select") || p.endsWith("/session/resume"))
        return json({
          ok: true,
          token: b.token,
          channel: sv,
          server: sv,
          ws: "/ws",
          roleDelete: true,
          roles: db.roles.filter((r) => r.account === (a || "local") && !r.deleted),
        });
      if (p.endsWith("/resolve"))
        return json({ ok: true, ticket: b.ticket, server: sv });
      return json({ ok: false, error: "unknown route" }, 404);
    }
    if (p.includes("/data/scene/")) {
      let s = scenes.get(Number(path.basename(p, ".json")));
      if (s) return json(s);
    }
    let rel = p.startsWith("/cdn/") ? p.slice(5) : null,
      base = rel !== null ? CDN : WEB;
    let file = path.resolve(base, "." + (rel !== null ? "/" + rel : p));
    if (!file.startsWith(base + path.sep) && file !== base) {
      res.writeHead(403);
      return res.end();
    }
    if (p.endsWith("/")) file = path.join(file, "index.html");
    if (!fs.existsSync(file) && p.startsWith("/data/"))
      file = path.join(CDN, p);
    if (!fs.existsSync(file) && rel?.startsWith("rese/")) {
      const versioned = path.join(CDN, "v/7c1bebf98598", rel);
      if (fs.existsSync(versioned)) file = versioned;
    }
    if (!fs.existsSync(file) && p.startsWith("/cdn/res/data/avatar/boss/")) {
      const defBoss = path.resolve(CDN, "res/data/avatar/boss/default.png");
      if (fs.existsSync(defBoss)) file = defBoss;
    }
    if (!fs.existsSync(file) && p.startsWith("/cdn/res/data/ico_jpg/")) {
      const defIco = path.resolve(CDN, "res/data/ico_jpg/icon_2471.jpg");
      if (fs.existsSync(defIco)) file = defIco;
    }
    if (!fs.existsSync(file) && rel !== null
      && FETCH_EXTENSIONS.has(path.extname(file).toLowerCase()) && fetchAllowed()) {
      try {
        let upstream = await fetch("https://cdn-mct.tepaylink.vn/h5/" + rel, {
          signal: AbortSignal.timeout(15000),
        });
        const declared = Number(upstream.headers?.get?.("content-length") || 0);
        if (upstream.ok && declared <= MAX_FETCH_BYTES) {
          const body = Buffer.from(await upstream.arrayBuffer());
          if (body.length <= MAX_FETCH_BYTES) {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, body);
          } else console.log("FETCH-TOO-BIG", p);
        }
      } catch (error) {
        // Offline or upstream error must not turn a missing asset into a 500.
        console.log("FETCH-FAIL", p, error.message);
      }
    }
    if (!fs.existsSync(file)) {
      console.log("MISS", p);
      res.writeHead(404);
      return res.end("Not found");
    }
    const asset = readAsset(file);
    const cacheControl = asset.rewritten ? "no-cache" : "public, max-age=3600";
    if (req.headers["if-none-match"] === asset.etag) {
      res.writeHead(304, { ETag: asset.etag, "Cache-Control": cacheControl });
      return res.end();
    }
    res.writeHead(200, {
      "Content-Type": asset.type,
      ETag: asset.etag,
      "Cache-Control": cacheControl,
    });
    res.end(asset.body);
  } catch (e) {
    console.error(e);
    res.writeHead(500);
    res.end("Server error");
  }
});
const { Writer, frames, validate } = require("./network/codec.cjs");
function send(ws, id, fn = () => { }) {
  if (ws.readyState !== 1) return;
  if (ws.bufferedAmount > config.maxBufferedBytes) { metrics.backpressure++; ws.close(1013, "Slow consumer"); return; }
  const w = new Writer();
  w.u16(0).i32(id); fn(w);
  const b = w.bytes();
  if (b.length > 65535) throw Error("outgoing frame length");
  b.writeUInt16BE(b.length);
  metrics.packetsOut++; ws.send(b);
}
function enter(ws) {
  ground.reset(ws);
  ws.ready = false;
  let r = ws.role;
  send(ws, 102, (w) => w.i32(r.scene).i16(r.x).i16(r.y).u8(0));
}
const { World } = require("./world/world.cjs");
const world = new World({
  enter: (peer, entity) => {
    send(peer, 103, w => { w.u16(1); entity.write(w); });
    gameplay.effects.snapshot(peer, entity); gameplay.jump.snapshot(peer, entity);
    const route = entity.peer && ground.remaining(entity.peer);
    if (route) send(peer, 105, w => w.u32(entity.id).u16(route.speed).raw(route.body.subarray(0, -1)));
  },
  leave: (peer, entity) => send(peer, 104, w => w.u16(1).u32(entity.id)),
});
const collision = new (require("./map/collision.cjs").CollisionMaps)(scenes, path.join(ROOT, "resolved-data/map"));
const gameplay = require("./gameplay/gameplay.cjs")({ send, clients, save, persist: async () => { save(); await checkpoint.flush(); }, world, collision, scenes, roles: () => db.roles, trainingDummy: process.env.TRAINING_DUMMY === "1", transfer: transferScene });
const instanceScenes = new Set(Object.values(gameplay.instance.definitions).map(instance => instance.sceneId));
const ground = new (require("./movement/ground.cjs").Ground)({
  collision,
  speed: ws => gameplay.movementSpeed(ws),
  allowed: ws => ws.ready && !!ws.entity && isAlive(ws.role)
    && !gameplay.effects.blocked(ws.entity) && !gameplay.jump.flying(ws),
  move: (ws, x, y) => { world.move(ws.entity, x, y); save(); },
});
function correctGround(ws) {
  ground.reset(ws);
  const peers = ws.entity ? world.observers(ws.entity) : [ws];
  for (const peer of peers) send(peer, 107, w => w.u32(ws.role.id).i16(ws.role.x).i16(ws.role.y).u8(0));
}
function tickGround(ws) {
  if (ground.tick(ws).stopped) correctGround(ws);
}
function transferScene(ws, sceneId, position) {
  if (gameplay.effects.blocked(ws.entity) || gameplay.jump.flying(ws)) return false;
  const dest = scenes.get(sceneId), map = collision.maps.get(sceneId);
  if (!dest || !map) return false;
  let point;
  if (position !== undefined) {
    const { x, y } = position || {};
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0
      || x >= dest.w || y >= dest.h || map.solid(x, y)) return false;
    point = { x, y };
  } else {
    const origin = dest.npcs?.[0] || { x: Math.floor(dest.w / 2), y: Math.floor(dest.h / 2) };
    for (let radius = 0; radius <= 30 && !point; radius++)for (let dx = -radius; dx <= radius && !point; dx++)for (let dy = -radius; dy <= radius; dy++) {
      const x = origin.x + dx, y = origin.y + dy;
      if (x >= 0 && y >= 0 && x < dest.w && y < dest.h && !map.solid(x, y)) { point = { x, y }; break; }
    }
  }
  if (!point) return false;
  gameplay.meditation.stop(ws); gameplay.auto.stop(ws); gameplay.jump.stop(ws);
  if (ws.entity) world.remove(ws.entity);
  ws.entity = null; ws.itemShop = null;
  Object.assign(ws.role, { scene: sceneId, ...point }); enter(ws); return true;
}
const titles = require("./gameplay/titles.cjs")({
  send,
  roles: () => db.roles,
  clients,
  save,
  inventory: gameplay.inventory,
  stats: gameplay.stats,
  currentHp: gameplay.currentHp,
  onChange: ws => {
    gameplay.sheet(ws);
    gameplay.self(ws);
    gameplay.resources(ws);
    const curHp = gameplay.currentHp(ws.role);
    const maxHp = gameplay.stats(ws.role).hp;
    if (ws.entity) {
      for (const peer of world.observers(ws.entity)) {
        send(peer, 110, w => w.u32(ws.role.id).i32(curHp).i32(maxHp));
      }
    }
    send(ws, 110, w => w.u32(ws.role.id).i32(curHp).i32(maxHp));
  }
});
// A background timer must never take the whole process down: one bad role or
// one closed socket would drop every player and lose unsaved state.
function safeTick(label, fn) {
  try { fn(); } catch (error) { console.error(label, error?.message || error); }
}
const titleTimer = setInterval(() => safeTick("title sync", () => titles.sync()), 2000); titleTimer.unref();
const x2Timer = setInterval(() => {
  for (const peer of clients) {
    if (peer.ready && peer.role) {
      safeTick("x2 tick", () => gameplay.activity.sendX2(peer));
    }
  }
}, 30000); x2Timer.unref();
function sendFeatures(ws) {
  send(ws, 1190, w => {
    const features = [
      { id: 1, open: 1, request: 86400 },
      { id: 2099, open: 1, request: 0 },
      { id: 3004, open: 0, request: 0 },
      { id: 2221, open: 0, request: 0 },
      { id: 3005, open: 1, request: 0 },
    ];
    w.u16(features.length);
    for (const f of features) {
      w.i32(f.id).u8(f.open ? 1 : 0).i32(f.request);
    }
  });
  send(ws, 1193, w => {
    w.str('https://discord.gg/mongchiton').u8(0);
  });
}
const ranking = require("./gameplay/ranking.cjs")({ send, roles: () => db.roles, clients, writeItem: gameplay.inventory.writeItem });
const appearance = require("./gameplay/appearance.cjs");
function writeEntity(w, r) {
  // Peers render this bar until the first S110 arrives, so it must be real HP.
  const stats = gameplay.stats(r);
  const hp = Math.min(stats.hp, r.combat?.hp ?? stats.hp);
  w.u32(r.id)
    .u8(1)
    .str(r.name)
    .i32(0)
    .i32(r.body)
    .u8(r.sex)
    .u16(r.level)
    .i16(r.x)
    .i16(r.y)
    .u8(0)
    .i32(hp)
    .i32(stats.hp)
    .u8(0);
  appearance.write(w, r).u16(0);
}
const autoTimer = setInterval(() => { for (const ws of clients) { try { tickGround(ws); gameplay.tick(ws); gameplay.auto.tick(ws) } catch (e) { console.error('auto tick', e.message); ws.auto = null } } }, 50);
autoTimer.unref();
const pingTimer = setInterval(() => {
  for (const peer of clients)
    if (peer.role) safeTick("ping", () => send(peer, 10002, (w) => w.f64(Date.now()).u16(0)));
}, 5000);
pingTimer.unref();
const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 65536 });
wss.on("connection", (ws) => {
  if (draining || clients.size >= config.maxConnections) { ws.close(1013, "Unavailable"); return; }
  ws.budget = new Budget(config.packetRate, config.packetBurst);
  clients.add(ws);
  ws.on("error", console.error);
  ws.on("close", () => {
    gameplay.trade.onDisconnect(ws);
    gameplay.instance.onDisconnect(ws);
    gameplay.marriage.onDisconnect(ws);
    clients.delete(ws);
    ground.reset(ws);
    if (ws.role) gameplay.social.logout(ws);
    gameplay.meditation.stop(ws);
    gameplay.jump.stop(ws);
    if (ws.role && owners.get(ws.role.id) === ws) {
      owners.delete(ws.role.id);
      if (ws.entity) world.remove(ws.entity);
    }
    if (ws.role) { save(); checkpoint.flush().catch(error => console.error("logout save", error.code || "failed")); }
  });
  let pending = 0, pendingBytes = 0, processing = Promise.resolve();
  ws.on("message", (data, isBinary) => {
    if (pending >= 64 || pendingBytes + data.length > 131072) { ws.close(1008, "Command queue full"); return; }
    pending++; pendingBytes += data.length;
    processing = processing.then(async () => {
      try {
        if (draining || ws.readyState !== 1) return;
        if (!isBinary) throw Error("binary required");
        const batch = frames(data);
        if (!ws.budget.take(batch.length)) { metrics.rateLimited++; ws.close(1008, "Rate limit"); return; }
        for (const { id, body: b } of batch) {
          validate(id, b);
          metrics.packetsIn++;
          let p = 0;
          const str = () => {
            let n = b.readUInt16BE(p);
            p += 2;
            let v = b.toString("utf8", p, p + n);
            p += n;
            return v;
          };

          if (id === 1) {
            p = 2;
            let token = str(),
              rid = b.readInt32BE(p);
            let r = db.roles.find((r) => r.id === rid);
            if (!r || r.deleted || await sessions.get(token) !== r.account) {
              ws.close(1008, "Invalid session");
              return;
            }
            const expires = await sessions.expiresAt(token);
            if (ws.readyState !== 1) return;
            if (expires <= Date.now()) { ws.close(1008, "Session expired"); return; }
            // A logout can revoke the token while this login is awaiting the store;
            // re-read it so a stale result cannot grant a session.
            if (await sessions.get(token) !== r.account) { ws.close(1008, "Invalid session"); return; }
            if (ws.role || owners.has(r.id) || gameplay.trade.isRoleLocked(r.id)) { ws.close(1008, "Role already connected or trade pending"); return; }
            owners.set(r.id, ws);
            ws.sessionToken = token;
            ws.sessionExpires = expires;
            if (r.body === 1) r.body = 158;
            ws.role = r;
            ws.lastActionTime = Date.now();
            send(ws, 101, (w) =>
              w.u32(r.id).str(r.name).u8(r.sex).i32(r.body).f64(Date.now()).u8(0),
            );
            delete r.meditating;
            gameplay.instance.onLogin?.(ws);
            gameplay.init(r);
            gameplay.self(ws);
            gameplay.sheet(ws);
            gameplay.catalog(ws);
            gameplay.inventory.login(ws);
            enter(ws);
            continue;
          }
          let r = ws.role;
          if (!r) { ws.close(1008, "Login required"); return; }
          if (Date.now() >= ws.sessionExpires) { ws.close(1008, "Session expired"); return; }
          // Settle elapsed walking before combat, NPC, portal and jump checks.
          tickGround(ws);
          if (!canHandlePacket(r, id, b)) {
            console.warn(`[death-state] rejected packet=${id} role=${r.id}`);
            if ([3, 10061, 10051].includes(id)) correctGround(ws);
            else send(ws, 112, w => w.u8(1).str('Không thể thực hiện khi đã tử vong.'));
            continue;
          }
          // The client may still send movement/portal packets during its predicted
          // flight. Ignore them: S107 would cancel the animation and snap the camera.
          if ([3, 10061, 10051].includes(id) && gameplay.jump.flying(ws)) { gameplay.jump.queueGround(ws, id, b); continue; }
          if ([3, 10061, 10051].includes(id) && gameplay.effects.blocked(ws.entity)) {
            correctGround(ws);
            continue;
          }
          if (gameplay.trade.guard(ws, id, b)) continue;
          if (titles.handle(ws, id, b)) continue;
          if (ranking(ws, id, b)) continue;
          const handled = gameplay.handle(ws, id, b);
          if (handled && typeof handled.then === "function" ? await handled : handled) {
            if (id === 819 && gameplay.jump.flying(ws)) ground.reset(ws);
            continue;
          }
          if (id === 1192) {
            const targetId = b.length >= 4 ? b.readUInt32BE(0) : (r ? r.id : 0);
            const targetRole = db.roles.find(role => role.id === targetId);
            send(ws, 1191, w => w.u32(targetId).u8(targetRole?.head || 1));
            continue;
          }
          // Local world travel costs 1 tpoint. Quote and charge use the same fee.
          if (id === 2040) {
            if (!ws.ready) continue;
            const target = b.readInt32BE(0);
            if (!scenes.has(target)) continue;
            send(ws, 2060, w => w.i32(target).i32(1).u8(0));
            continue;
          }
          if (id === 2041) {
            const target = b.readInt32BE(0);
            const notice = text => send(ws, 112, w => w.u8(1).str(text));
            if (!ws.ready || !ws.entity || target === r.scene || !scenes.has(target)) {
              notice("Không thể dịch chuyển tới bản đồ này.");
              continue;
            }
            if (r.activeInstance || r.instanceReturn || instanceScenes.has(target)) {
              notice("Hãy dùng NPC vào phó bản hoặc cổng thoát phó bản.");
              continue;
            }
            if ((r.combat?.hp ?? 1) <= 0) {
              notice("Không thể dịch chuyển khi đã tử vong.");
              continue;
            }
            if (!Number.isFinite(r.wallet?.gold) || r.wallet.gold < 1) {
              notice("Không đủ tpoint để dịch chuyển (cần 1 tpoint).");
              continue;
            }
            if (!transferScene(ws, target)) {
              notice("Hiện không thể dịch chuyển tới bản đồ này.");
              continue;
            }
            r.wallet.gold -= 1;
            send(ws, 850, w => w.f64(r.wallet.gold).f64(r.wallet.locked || 0).f64(0));
            save();
            continue;
          }
          if (id === 2) {
            if (b.readInt32BE() !== r.scene || ws.ready) continue;
            ws.ready = true;
            gameplay.dummy(ws);
            ws.entity = { id: r.id, scene: r.scene, x: r.x, y: r.y, peer: ws, write: w => writeEntity(w, r) };
            world.add(ws.entity);
            gameplay.effects.restore(ws.entity);
            gameplay.effects.snapshot(ws, ws.entity);
            gameplay.combo.reset(ws, true);
            gameplay.auto.configPacket(ws);
            gameplay.jump.state(ws);
            gameplay.resources(ws);
            gameplay.meridian.login(ws);
            gameplay.mounts.login(ws);
            gameplay.tasks.login(ws);
            // Restore the corpse before the revive dialog: the shipped client
            // closes S680 on the next frame unless EntityDead arrived first.
            if (!isAlive(r)) gameplay.death(ws);
            gameplay.instance.snapshot(ws);
            gameplay.marriage.login(ws);
            titles.ready(ws);
            gameplay.social.login(ws);
            gameplay.guild.login(ws);
            gameplay.biguan.login(ws);
            gameplay.activity.login(ws);
            gameplay.gift?.sendDots(ws);
            gameplay.voice.login(ws);
            sendFeatures(ws);
            send(ws, 116, w => { w.u32(r.id); appearance.write(w, r) });
            continue;
          }
          if (id === 4) {
            let channel = b[p++],
              text = str().slice(0, 300);
            // Empty text and unknown channels would render as broken tabs. The
            // token bucket keeps a flood from drowning the scene while still
            // letting a normal player fire off a few lines in a row.
            if (channel > 9 || !text.trim()) continue;
            const now = Date.now();
            ws.chatTokens = Math.min(config.chatBurst,
              (ws.chatTokens ?? config.chatBurst) + (now - (ws.chatAt ?? now)) * config.chatRate / 1000);
            ws.chatAt = now;
            if (ws.chatTokens < 1) continue;
            ws.chatTokens -= 1;
            for (const peer of clients)
              if (peer.role?.scene === r.scene)
                send(peer, 108, (w) =>
                  w.u8(channel).u32(r.id).str(r.name).str(text),
                );
            continue;
          }
          if (id === 3) {
            if (!ws.ready) continue;
            const result = ground.stop(ws, b);
            if (!result.ok) { correctGround(ws); continue; }
            for (const peer of world.observers(ws.entity))
              if (peer !== ws)
                send(peer, 106, (w) =>
                  w
                    .u32(r.id)
                    .i16(result.x)
                    .i16(result.y)
                    .u8(b[4] || 0),
                );
            continue;
          }
          if (id === 10061) {
              if (!ws.ready) continue;
              const result = ground.walk(ws, b);
              if (!result.ok) { correctGround(ws); continue; }
              for (const peer of world.observers(ws.entity))
                if (peer !== ws)
                  send(peer, 105, w => w.u32(r.id).u16(gameplay.movementSpeed(ws)).raw(b.subarray(0, -1)));
              continue;
            }
            if (id === 10051) {
              if (r.activeInstance || r.instanceReturn) { gameplay.instance.handle(ws, 654, b); continue; }
              let x = b.readInt16BE(0),
                y = b.readInt16BE(2),
                s = scenes.get(r.scene),
                t = s.trans?.find(
                  (t) => Math.abs(t.x - x) <= 1 && Math.abs(t.y - y) <= 1,
                );
              if (ws.ready && t && Math.max(Math.abs(r.x - t.x), Math.abs(r.y - t.y)) <= 1 && scenes.has(t.target)) {
                if (instanceScenes.has(t.target)) {
                  send(ws, 112, w => w.u8(1).str("Hãy dùng NPC để kiểm tra điều kiện vào phó bản."));
                  continue;
                }
                let dest = scenes.get(t.target),
                  back = dest.trans?.find((t) => t.target === r.scene);
                world.remove(ws.entity);
                ws.entity = null;
                r.scene = t.target;
                r.x = back?.x || Math.floor(dest.w / 2);
                r.y = back?.y || Math.floor(dest.h / 2);
                enter(ws);
                save();
              }
            }
          }
        } catch (e) {
          metrics.packetErrors++;
          console.error("packet", e.message);
          ws.close(1002, "Malformed packet");
        } finally { pending--; pendingBytes -= data.length; }
      }).catch(() => { ws.close(1011, "Command processing failed"); });
  });
});
async function bootstrap() {
  if (process.env.MYSQL_URL) {
    sqlStore = require("./database/mysql.cjs").MysqlStore.connect(process.env.MYSQL_URL);
    db = await sqlStore.load();
    checkpoint.write = snapshot => sqlStore.write(snapshot);
  }
  if (process.env.REDIS_URL) sessions = await require("./cache/redis-sessions.cjs").RedisSessions.connect(process.env.REDIS_URL, config.sessionTtlMs);
  server.listen(Number(process.env.PORT || 3100), process.env.HOST || "127.0.0.1", () => console.log("Local client: http://localhost:" + (process.env.PORT || 3100) + "/choi/"));
}
bootstrap().catch(async () => {
  console.error("Startup failed: check storage connectivity and migrations");
  clearInterval(pingTimer);
  clearInterval(autoTimer); clearInterval(checkpoint.timer);
  await sqlStore?.close(); await sessions.close?.(); process.exitCode = 1;
});

function shutdown() {
  if (draining) return;
  draining = true;
  clearInterval(pingTimer);
  clearInterval(autoTimer);
  gameplay.trade.close();
  gameplay.marriage.close();
  gameplay.effects.close();
  gameplay.jump.close();
  const deadline = setTimeout(() => { for (const ws of clients) ws.terminate(); server.closeAllConnections(); }, 5000);
  deadline.unref();
  for (const ws of clients) ws.close(1001, "Server shutdown");
  server.close(async () => {
    try { save(); await checkpoint.close(); } catch { process.exitCode = 1; console.error("shutdown save failed"); }
    finally { await sqlStore?.close(); await sessions.close?.(); clearTimeout(deadline); }
  });
  wss.close();
}
// Last line of defence: log and keep serving. Exiting here would drop every
// player and could lose state that has not reached a checkpoint yet.
process.on("uncaughtException", error => console.error("uncaught", error?.stack || error));
process.on("unhandledRejection", error => console.error("unhandled", error?.stack || error));
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

module.exports = { server, wss, shutdown };
