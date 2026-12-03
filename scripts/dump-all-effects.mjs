import fs from 'fs';
import path from 'path';

async function main() {
  const modXL = await import('../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-XLVHUKE3.js');
  const mod5L = await import('../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-5LYL4IQS.js');
  const resConfig = JSON.parse(fs.readFileSync('server/config/resources.json', 'utf8'));
  modXL.i(resConfig);
  const key = modXL.a(resConfig.k, resConfig.g);

  const outDir = 'dumped_effects';
  fs.mkdirSync(outDir, { recursive: true });

  const reseBase = 'client/cdn-mct.tepaylink.vn/h5/rese';
  const existingVres = new Set();
  function collect(dir) {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, f.name);
      if (f.isDirectory()) collect(full);
      else if (f.name.endsWith('.vres')) {
        const rel = path.relative(path.join(reseBase, '..'), full).split(path.sep).join('/');
        existingVres.add(rel);
      }
    }
  }
  collect(reseBase);

  const matched = [];
  for (let id = 1; id <= 25000; id++) {
    const rel = modXL.w('data/avatar/effect/eid' + id + '.tse');
    if (existingVres.has(rel)) {
      matched.push(id);
    }
  }
  console.log(`Found ${matched.length} matched effects.`);

  const infoList = [];
  for (const id of matched) {
    const rel = modXL.w('data/avatar/effect/eid' + id + '.tse');
    const full = path.join('client/cdn-mct.tepaylink.vn/h5', rel);
    try {
      const raw = fs.readFileSync(full);
      const u8 = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
      const dec = modXL.d(key, u8);
      const parsed = await mod5L.d(dec);
      const s = parsed.statuses[0];
      if (s?.jpeg) {
        fs.writeFileSync(path.join(outDir, `eid${id}.jpg`), Buffer.from(s.jpeg));
      }
      infoList.push({
        id,
        frames: s?.frameCount || s?.frames,
        parts: s?.parts?.length,
        hasJpeg: !!s?.jpeg,
        jpegSize: s?.jpeg?.byteLength
      });
    } catch (e) {
      infoList.push({ id, error: e.message });
    }
  }

  fs.writeFileSync('dumped_effects_info.json', JSON.stringify(infoList, null, 2));
  console.log('Saved all dumped effects!');
}

main().catch(console.error);
