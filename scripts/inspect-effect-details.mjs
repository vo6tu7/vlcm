import fs from 'fs';
import path from 'path';

async function main() {
  const modXL = await import('../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-XLVHUKE3.js');
  const mod5L = await import('../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-5LYL4IQS.js');
  const resConfig = JSON.parse(fs.readFileSync('server/config/resources.json', 'utf8'));
  modXL.i(resConfig);
  const key = modXL.a(resConfig.k, resConfig.g);

  const candidateIds = [
    2271, 2472, 2473, 2475, 2476, 2478, 2479, 2481, 2482, 2483, 2484,
    2501, 2759, 2880, 2881, 2882, 2883,
    10117, 10153, 10155, 10309, 10311, 10312, 10313, 10314
  ];

  for (const id of candidateIds) {
    const rel = modXL.w('data/avatar/effect/eid' + id + '.tse');
    const full = path.join('client/cdn-mct.tepaylink.vn/h5', rel);
    if (!fs.existsSync(full)) continue;

    const raw = fs.readFileSync(full);
    const u8 = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
    const dec = modXL.d(key, u8);
    try {
      const parsed = await mod5L.d(dec);
      const s = parsed.statuses[0] || {};
      const parts = (s.parts || []).filter(Boolean);
      console.log(`eid${id}: name=${s.name}, frames=${s.frames}, time=${s.time}, w=${s.width}, h=${s.height}, parts=${parts.length}, firstPart:`, parts[0] ? { w: parts[0].w, h: parts[0].h, tx: parts[0].tx, ty: parts[0].ty } : null);
    } catch (e) {
      console.log(`eid${id}: error parsing:`, e.message);
    }
  }
}

main().catch(console.error);
