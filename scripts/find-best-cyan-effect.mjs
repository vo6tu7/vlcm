import fs from 'fs';
import path from 'path';

async function main() {
  const modXL = await import('../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-XLVHUKE3.js');
  const mod5L = await import('../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-5LYL4IQS.js');
  const resConfig = JSON.parse(fs.readFileSync('server/config/resources.json', 'utf8'));
  modXL.i(resConfig);
  const key = modXL.a(resConfig.k, resConfig.g);

  const upstreamIds = JSON.parse(fs.readFileSync('upstream_effects.json', 'utf8'));
  console.log(`Analyzing ${upstreamIds.length} upstream effects...`);

  const outDir = 'all_cyan_candidates';
  fs.mkdirSync(outDir, { recursive: true });

  const results = [];
  const concurrency = 30;
  let idx = 0;

  async function worker() {
    while (idx < upstreamIds.length) {
      const id = upstreamIds[idx++];
      const rel = modXL.w('data/avatar/effect/eid' + id + '.tse');
      const url = 'https://cdn-mct.tepaylink.vn/h5/' + rel;
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
        if (!res.ok) continue;
        const buf = Buffer.from(await res.arrayBuffer());
        const u8 = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
        const dec = modXL.d(key, u8);
        const parsed = await mod5L.d(dec);
        const s = parsed.statuses[0];
        if (!s || !s.jpeg) continue;

        // Save JPEG
        const jpegBuf = Buffer.from(s.jpeg);
        // Save to outDir
        fs.writeFileSync(path.join(outDir, `eid${id}.jpg`), jpegBuf);

        results.push({
          id,
          name: s.name,
          frames: s.frames || s.frameCount,
          time: s.time,
          partsCount: s.parts?.length,
          samplePart: s.parts?.find(Boolean),
          size: jpegBuf.length
        });
      } catch (e) {}
    }
  }

  const workers = Array.from({ length: concurrency }, () => worker());
  await Promise.all(workers);
  console.log(`\nDownloaded ${results.length} effect jpegs.`);
  fs.writeFileSync('all_effects_meta.json', JSON.stringify(results, null, 2));
}

main().catch(console.error);
