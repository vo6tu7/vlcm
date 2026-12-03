import fs from 'fs';
import path from 'path';

async function main() {
  const mod = await import('../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-XLVHUKE3.js');
  const resConfig = JSON.parse(fs.readFileSync('server/config/resources.json', 'utf8'));
  
  const err = mod.i(resConfig);
  console.log('Init error:', err);
  
  // Test hashing eid10117
  const hash10117 = mod.w('data/avatar/effect/eid10117.tse');
  console.log('data/avatar/effect/eid10117.tse ->', hash10117);
  
  // Let's test a list of candidate effect IDs
  const testIds = [
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    100, 101, 102, 103,
    1001, 1002, 1003,
    2001, 2002, 2003, 2271, 2471, 2472, 2473, 2475, 2476, 2478, 2479, 2481, 2482, 2483, 2484,
    2759, 2879, 2880, 2881, 2882, 2883,
    3311, 3322,
    50002, 100001,
    10117, 10153, 10155, 10160, 10162, 10163, 10164, 10165,
    10311, 10312, 10327, 10328, 10610
  ];
  
  const found = [];
  for (const id of testIds) {
    const vresRel = mod.w('data/avatar/effect/eid' + id + '.tse');
    const full = path.join('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598', vresRel);
    if (fs.existsSync(full)) {
      found.push({ id, vresRel, size: fs.statSync(full).size });
    }
  }
  console.log('Found on local disk:', found);
}

main().catch(console.error);
