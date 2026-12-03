import fs from 'fs';
import path from 'path';

async function main() {
  const mod = await import('../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-XLVHUKE3.js');
  const resConfig = JSON.parse(fs.readFileSync('server/config/resources.json', 'utf8'));
  mod.i(resConfig);

  // Read all existing vres files in rese/
  const reseBase = 'client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/rese';
  const existingVres = new Set();
  function collect(dir) {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, f.name);
      if (f.isDirectory()) collect(full);
      else if (f.name.endsWith('.vres')) {
        const rel = path.relative(path.join(reseBase, '..'), full).replace(/\\/g, '/');
        existingVres.add(rel);
      }
    }
  }
  collect(reseBase);
  console.log('Total cached vres files:', existingVres.size);

  // Check which effects match existing cached vres files!
  const matched = [];
  // Scan range 1..15000 for effect IDs
  for (let id = 1; id <= 12000; id++) {
    const rel = mod.w('data/avatar/effect/eid' + id + '.tse');
    if (existingVres.has(rel)) {
      matched.push({ id, rel });
    }
  }
  console.log('Matched effects currently cached on disk:', matched);
}

main().catch(console.error);
