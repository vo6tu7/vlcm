import fs from 'fs';

async function main() {
  const modXL = await import('../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-XLVHUKE3.js');
  const resConfig = JSON.parse(fs.readFileSync('server/config/resources.json', 'utf8'));
  modXL.i(resConfig);

  // We want to test IDs: 1 to 3000, and 10000 to 11000
  const idsToCheck = [];
  for (let i = 1; i <= 3000; i++) idsToCheck.push(i);
  for (let i = 10000; i <= 10600; i++) idsToCheck.push(i);

  console.log(`Checking ${idsToCheck.length} IDs against upstream CDN...`);

  const existing = [];
  const concurrency = 40;
  let idx = 0;

  async function worker() {
    while (idx < idsToCheck.length) {
      const id = idsToCheck[idx++];
      const rel = modXL.w('data/avatar/effect/eid' + id + '.tse');
      const url = 'https://cdn-mct.tepaylink.vn/h5/' + rel;
      try {
        const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(4000) });
        if (res.ok) {
          existing.push(id);
          process.stdout.write(`${id} `);
        }
      } catch (e) {}
    }
  }

  const workers = Array.from({ length: concurrency }, () => worker());
  await Promise.all(workers);

  console.log('\nDone! Found total existing upstream effects:', existing.length);
  fs.writeFileSync('upstream_effects.json', JSON.stringify(existing.sort((a,b) => a - b)));
}

main();
