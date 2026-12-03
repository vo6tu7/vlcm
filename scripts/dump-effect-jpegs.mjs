import fs from 'fs';
import path from 'path';

async function main() {
  const modXL = await import('../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-XLVHUKE3.js');
  const mod5L = await import('../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-5LYL4IQS.js');
  const resConfig = JSON.parse(fs.readFileSync('server/config/resources.json', 'utf8'));
  modXL.i(resConfig);
  const key = modXL.a(resConfig.k, resConfig.g);

  const testIds = [10309, 10311, 10312, 10313, 10314, 2880, 2881, 2882, 2475, 10153, 2759];

  for (const id of testIds) {
    const rel = modXL.w('data/avatar/effect/eid' + id + '.tse');
    const full = path.join('client/cdn-mct.tepaylink.vn/h5', rel);
    if (!fs.existsSync(full)) continue;

    const raw = fs.readFileSync(full);
    const u8 = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
    const dec = modXL.d(key, u8);
    const parsed = await mod5L.d(dec);
    const s = parsed.statuses[0];
    if (s?.jpeg) {
      const outPath = `effect_${id}.jpg`;
      fs.writeFileSync(outPath, Buffer.from(s.jpeg));
      console.log(`Saved ${outPath}, size: ${s.jpeg.byteLength} bytes`);
    }
  }
}

main().catch(console.error);
