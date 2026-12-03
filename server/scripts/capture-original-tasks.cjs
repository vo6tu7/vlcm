// Captures original task definitions (packet 321) from a browser logged into the
// original game, then merges them into resolved-data/original-tasks.json.
//   node server/scripts/capture-original-tasks.cjs --launch
//   ORIGINAL_CDP_URL=http://127.0.0.1:9222 node server/scripts/capture-original-tasks.cjs
// Add --import to also merge into server/data/tasks.json.
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '../..');
const capturedFile = path.join(root, 'resolved-data/original-tasks.json');
const catalogFile = path.join(root, 'server/data/tasks.json');
const DEFAULT_URL = process.env.ORIGINAL_URL || 'https://h5.mongchiton.vn/choi/';
const SYNC = [0, 6, 0, 0, 1, 0x33]; // frame 307, empty body

function parseArgs(argv) {
  const out = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--launch') out.launch = true;
    else if (a === '--import') out.import = true;
    else if (a === '--cdp') out.cdp = argv[++i];
    else if (a === '--url') out.url = argv[++i];
    else if (a === '--profile') out.profile = argv[++i];
    else if (a === '--seconds') out.seconds = Number(argv[++i]);
    else if (a === '--idle') out.idle = Number(argv[++i]);
  }
  out.cdp = out.cdp || process.env.ORIGINAL_CDP_URL;
  out.url = out.url || DEFAULT_URL;
  out.seconds = out.seconds || 900;
  out.idle = out.idle || 0;
  out.profile = out.profile || path.join(root, 'server/storage/original-profile');
  return out;
}

// Runs inside the page. Keeps every WebSocket instance that sends anything,
// records raw frames, and exposes a sync trigger.
function hookSource() {
  if (window.__mctHook) return;
  const state = { socks: [], sent: [], incoming: [] };
  window.__mctHook = state;
  const hex = d => {
    try {
      let u;
      if (typeof d === 'string') u = new TextEncoder().encode(d);
      else if (d instanceof ArrayBuffer) u = new Uint8Array(d);
      else if (ArrayBuffer.isView(d)) u = new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
      else return '';
      return Array.from(u, b => b.toString(16).padStart(2, '0')).join('');
    } catch { return ''; }
  };
  const record = (dir, data) => {
    const h = hex(data);
    if (!h) return;
    state[dir].push({ t: Date.now(), hex: h });
    if (state[dir].length > 20000) state[dir].splice(0, state[dir].length - 4000);
  };
  const watch = sock => {
    if (!sock || sock.__mctWatched) return;
    sock.__mctWatched = true;
    state.socks.push(sock);
    sock.addEventListener('message', ev => {
      if (ev.data instanceof Blob) ev.data.arrayBuffer().then(b => record('incoming', b)).catch(() => {});
      else record('incoming', ev.data);
    });
  };
  const send = WebSocket.prototype.send;
  WebSocket.prototype.send = function (data) {
    try { watch(this); record('sent', data); } catch {}
    return send.call(this, data);
  };
  window.__mctSync = () => {
    for (const sock of state.socks) {
      try { sock.send(new Uint8Array([0, 6, 0, 0, 1, 0x33])); } catch {}
    }
    return state.socks.length;
  };
  window.__mctDrain = () => {
    const out = { incoming: state.incoming, sent: state.sent };
    state.incoming = [];
    state.sent = [];
    return out;
  };
}

class Reader {
  constructor(b) { this.b = b; this.o = 0; }
  need(n) { if (this.o + n > this.b.length) throw Error('short packet'); }
  u8() { this.need(1); return this.b.readUInt8(this.o++); }
  u16() { this.need(2); const v = this.b.readUInt16BE(this.o); this.o += 2; return v; }
  i16() { this.need(2); const v = this.b.readInt16BE(this.o); this.o += 2; return v; }
  i32() { this.need(4); const v = this.b.readInt32BE(this.o); this.o += 4; return v; }
  f64() { this.need(8); const v = this.b.readDoubleBE(this.o); this.o += 8; return v; }
  str() { const n = this.u16(); this.need(n); const v = this.b.subarray(this.o, this.o + n).toString(); this.o += n; return v; }
}

function readNpc(r) {
  return { id: r.i32(), name: r.str(), sceneId: r.i32(), sceneName: r.str(), x: r.i16(), y: r.i16() };
}

// Mirrors writeInfo() in server/src/gameplay/tasks.cjs.
function decodeInfo(body) {
  const r = new Reader(body);
  const d = { id: r.i32(), type: r.u8(), name: r.str(), level: r.u16(), upLevel: r.u16(), endLevel: r.u16(), canAbandon: r.u8() !== 0, premise: r.i32() };
  d.acceptNpc = readNpc(r);
  d.endNpc = readNpc(r);
  d.exp = r.f64();
  d.copper = r.f64();
  d.rewards = [];
  for (let n = r.u8(); n > 0; n--) d.rewards.push({ id: r.i32(), count: r.i32(), party: r.u8(), name: r.str(), icon: r.i32() });
  d.objectives = [];
  for (let n = r.u8(); n > 0; n--) d.objectives.push({ kind: r.u8(), id: r.i32(), need: r.i32(), name: r.str(), sceneId: r.i32(), sceneName: r.str(), x: r.i16(), y: r.i16() });
  for (const key of ['publishDes', 'unEndDes', 'endDes', 'targetDes']) d[key] = r.str();
  d.dialogs = [];
  for (let n = r.u8(); n > 0; n--) {
    const dialog = { type: r.u8(), npcId: r.i32(), pages: [] };
    for (let p = r.u8(); p > 0; p--) dialog.pages.push({ speakerId: r.i32(), speakerName: r.str(), speakerIcon: r.i32(), text: r.str(), reply: r.str() });
    d.dialogs.push(dialog);
  }
  return d;
}

function decodeState(body) {
  const r = new Reader(body);
  const id = r.i32(), state = r.u8(), counts = [];
  for (let n = r.u8(); n > 0; n--) counts.push(r.i32());
  return { id, state, counts };
}

function decodeFrames(hex) {
  const b = Buffer.from(hex, 'hex');
  const frames = [];
  for (let off = 0; off + 6 <= b.length;) {
    const length = b.readUInt16BE(off);
    if (length < 6 || off + length > b.length) break;
    frames.push({ id: b.readInt32BE(off + 2), body: b.subarray(off + 6, off + length) });
    off += length;
  }
  return frames;
}

function validTask(d) {
  return Number.isInteger(d.id) && d.id > 0 && typeof d.name === 'string' && d.acceptNpc && Number.isInteger(d.acceptNpc.id) && d.endNpc && Array.isArray(d.objectives) && d.objectives.length > 0;
}

async function isGamePage(page) {
  try {
    const url = page.url();
    if (!/^https?:/.test(url)) return false;
    if (/h5\.mongchiton\.vn|play\.volamcm\.com|127\.0\.0\.1|localhost/.test(url)) return true;
    return await page.evaluate(() => !!window.__mctHook && window.__mctHook.socks.length > 0);
  } catch { return false; }
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.launch && !args.cdp) throw Error('Set ORIGINAL_CDP_URL (or --cdp URL) to a browser logged into the original game, or use --launch');
  let browser, context, ownContext = false;
  if (args.launch) {
    await fs.mkdir(args.profile, { recursive: true });
    context = await chromium.launchPersistentContext(args.profile, {
      channel: 'msedge', headless: false,
      args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader']
    });
    browser = context.browser();
    ownContext = true;
    await context.addInitScript(hookSource);
    const page = context.pages()[0] || await context.newPage();
    await page.goto(args.url).catch(() => {});
    console.log('Đăng nhập vào bản gốc trong cửa sổ vừa mở, vào game rồi mở bảng nhiệm vụ.');
  } else {
    browser = await chromium.connectOverCDP(args.cdp);
    context = browser.contexts()[0] || await browser.newContext();
    await context.addInitScript(hookSource).catch(() => {});
  }

  const tasks = new Map();
  const states = new Map();
  const interesting = { sent: {}, incoming: 0 };
  let synced = 0, lastInject = 0, lastCapture = Date.now();
  const hookText = `(${hookSource})()`;
  const deadline = Date.now() + args.seconds * 1000;

  const drain = async () => {
    for (const page of context.pages()) {
      if (!(await isGamePage(page))) continue;
      if (Date.now() - lastInject > 3000) {
        await page.evaluate(hookText).catch(() => {});
        lastInject = Date.now();
      }
      if (Date.now() - synced > 5000) {
        const n = await page.evaluate(() => window.__mctSync && window.__mctSync()).catch(() => 0);
        if (n) synced = Date.now();
      }
      const log = await page.evaluate(() => window.__mctDrain && window.__mctDrain()).catch(() => null);
      if (!log) continue;
      for (const entry of log.sent) for (const f of decodeFrames(entry.hex)) interesting.sent[f.id] = (interesting.sent[f.id] || 0) + 1;
      for (const entry of log.incoming) for (const f of decodeFrames(entry.hex)) {
        interesting.incoming++;
        try {
          if (f.id === 321) {
            const d = decodeInfo(f.body);
            if (!validTask(d)) continue;
            if (!tasks.has(d.id)) console.log('Nhiệm vụ', d.id, d.name, '| NPC', d.acceptNpc.name, d.acceptNpc.sceneName);
            tasks.set(d.id, d);
            lastCapture = Date.now();
          } else if (f.id === 322) {
            const s = decodeState(f.body);
            states.set(s.id, s);
          }
        } catch {}
      }
    }
  };

  const tick = setInterval(() => drain().catch(() => {}), 500);
  let done = false;
  const finish = async () => {
    if (done) return;
    done = true;
    clearInterval(tick);
    const list = [...tasks.values()].sort((a, b) => a.id - b.id);
    let saved = null;
    if (list.length) {
      let previous = { source: 'https://h5.mongchiton.vn', build: '7c1bebf98598', tasks: [] };
      try { previous = JSON.parse(await fs.readFile(capturedFile)); } catch {}
      const merged = new Map((previous.tasks || []).map(d => [d.id, d]));
      for (const d of list) merged.set(d.id, d);
      saved = {
        source: previous.source || 'https://h5.mongchiton.vn',
        build: previous.build || '7c1bebf98598',
        capturedAt: new Date().toISOString(),
        scope: previous.scope || 'Captured from the original game',
        tasks: [...merged.values()].sort((a, b) => a.id - b.id),
        state: [...states.values()]
      };
      await fs.writeFile(capturedFile, JSON.stringify(saved, null, 2));
      console.log('Đã ghi', saved.tasks.length, 'nhiệm vụ vào', path.relative(root, capturedFile));
      if (args.import) {
        let catalog = [];
        try { catalog = JSON.parse(await fs.readFile(catalogFile)); } catch {}
        const byId = new Map(catalog.map(d => [d.id, d]));
        let added = 0;
        for (const d of list) if (!byId.has(d.id)) { byId.set(d.id, d); added++; }
        await fs.writeFile(catalogFile, JSON.stringify([...byId.values()].sort((a, b) => a.id - b.id), null, 2));
        console.log('Đã nhập', added, 'nhiệm vụ mới vào', path.relative(root, catalogFile));
      }
    } else {
      console.log('Không bắt được gói 321 nào. Kiểm tra đã vào game và mở bảng nhiệm vụ chưa.');
    }
    console.log('Gói gửi lên:', interesting.sent, '| Gói nhận:', interesting.incoming);
    if (ownContext) await context.close().catch(() => {});
    else await browser.close().catch(() => {});
    process.exit(list.length ? 0 : 1);
  };
  const stop = () => finish().catch(e => { console.error(e); process.exit(1); });
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  setTimeout(stop, args.seconds * 1000).unref();
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 500));
    if (args.idle && tasks.size && Date.now() - lastCapture > args.idle * 1000) break;
  }
  await finish();
}
module.exports = { decodeInfo, decodeState, decodeFrames, hookSource, SYNC };
if (require.main === module) main().catch(e => { console.error(e.message); process.exit(1); });
