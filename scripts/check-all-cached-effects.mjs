import fs from 'fs';
import path from 'path';

async function main() {
  const modXL = await import('../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-XLVHUKE3.js');
  const resConfig = JSON.parse(fs.readFileSync('server/config/resources.json', 'utf8'));
  modXL.i(resConfig);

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
  console.log('Total cached vres files in h5/rese:', existingVres.size);

  const matched = [];
  // Scan all effect IDs 1..20000
  for (let id = 1; id <= 20000; id++) {
    const rel = modXL.w('data/avatar/effect/eid' + id + '.tse');
    if (existingVres.has(rel)) {
      matched.push({ id, rel });
    }
  }
  console.log('Matched effects currently cached in h5/rese:', matched);
}

main().catch(console.error);
