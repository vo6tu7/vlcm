import fs from 'fs';
import https from 'https';

async function checkUrl(url) {
  return new Promise((resolve) => {
    https.request(url, { method: 'HEAD', timeout: 5000 }, (res) => {
      resolve(res.statusCode);
    }).on('error', () => resolve(0)).on('timeout', () => resolve(0)).end();
  });
}

async function main() {
  const mod = await import('../client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-XLVHUKE3.js');
  const resConfig = JSON.parse(fs.readFileSync('server/config/resources.json', 'utf8'));
  mod.i(resConfig);

  console.log('Testing effects on official CDN...');
  
  // Test IDs that we decoded from main.js:
  const ids = [
    2271, 2472, 2473, 2475, 2476, 2478, 2479, 2481, 2482, 2483, 2484,
    2759, 2879, 2880, 2881, 2882, 2883,
    10117, 10153, 10155, 10160, 10162, 10163, 10164, 10165,
    10311, 10312, 10610
  ];

  for (const id of ids) {
    const vres = mod.w('data/avatar/effect/eid' + id + '.tse');
    const urlEnc = 'https://cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/' + vres;
    const urlPlain = 'https://cdn-mct.tepaylink.vn/h5/res/data/avatar/effect/eid' + id + '.tse';
    
    const [scEnc, scPlain] = await Promise.all([checkUrl(urlEnc), checkUrl(urlPlain)]);
    console.log(`eid${id}: enc=${scEnc}, plain=${scPlain}`);
  }
}

main().catch(console.error);
