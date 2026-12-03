import fs from 'fs';
import path from 'path';

async function main() {
  const modXL = await import('../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-XLVHUKE3.js');
  const mod5L = await import('../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-5LYL4IQS.js');
  const resConfig = JSON.parse(fs.readFileSync('server/config/resources.json', 'utf8'));
  modXL.i(resConfig);
  const key = modXL.a(resConfig.k, resConfig.g);

  const outDir = 'candidate_effects_2';
  fs.mkdirSync(outDir, { recursive: true });

  const ids = [];
  for (let i = 10031; i <= 10120; i++) ids.push(i);

  const concurrency = 20;
  let idx = 0;

  async function worker() {
    while (idx < ids.length) {
      const id = ids[idx++];
      const rel = modXL.w('data/avatar/effect/eid' + id + '.tse');
      const url = 'https://cdn-mct.tepaylink.vn/h5/' + rel;
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
        if (!res.ok) continue;
        const buf = Buffer.from(await res.arrayBuffer());
        const u8 = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
        const dec = modXL.d(key, u8);
        const parsed = await mod5L.d(dec);
        const s = parsed.statuses[0];
        if (s?.jpeg) {
          fs.writeFileSync(path.join(outDir, `eid${id}.jpg`), Buffer.from(s.jpeg));
          console.log(`Saved eid${id}.jpg, frames: ${s.frameCount}`);
        }
      } catch(e) {}
    }
  }

  const workers = Array.from({ length: concurrency }, () => worker());
  await Promise.all(workers);
  console.log('Finished downloading batch 2.');
}

main();
