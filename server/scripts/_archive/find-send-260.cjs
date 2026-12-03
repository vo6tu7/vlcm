const fs = require('fs');
const content = fs.readFileSync('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/main.js', 'utf8');

// Find where packet 260 is sent
let idx = 0;
while ((idx = content.indexOf('260', idx)) !== -1) {
  let sub = content.slice(Math.max(0, idx - 50), idx + 100);
  if (sub.includes('send') || sub.includes('socket') || sub.includes('emit')) {
    console.log('at', idx, sub);
  }
  idx += 3;
}
