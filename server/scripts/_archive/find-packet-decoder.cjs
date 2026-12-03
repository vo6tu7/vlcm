const fs = require('fs');

for (const f of ['chunk-36AYNLEF.js', 'chunk-4MXPQOSL.js', 'chunk-HPGYQGJC.js', 'chunk-YONW573M.js', 'chunk-RULH24N7.js']) {
  const content = fs.readFileSync('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/' + f, 'utf8');
  // Look for 971 or 0x3cb or 970 or 0x3ca
  const idx = content.indexOf('0x3cb');
  if (idx !== -1) {
    console.log(`=== ${f} ===`);
    console.log(content.slice(Math.max(0, idx - 200), Math.min(content.length, idx + 400)));
  }
}
