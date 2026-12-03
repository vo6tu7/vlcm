const fs = require('fs');

for (const f of ['chunk-JZXHKH7C.js', 'chunk-X7RXBXQZ.js', 'chunk-YK442HTZ.js', 'chunk-YONW573M.js', 'main.js']) {
  const content = fs.readFileSync('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/' + f, 'utf8');
  const idx = content.indexOf('0x3cb');
  if (idx !== -1) {
    console.log(`=== ${f} ===`);
    console.log(content.slice(Math.max(0, idx - 150), Math.min(content.length, idx + 250)));
  }
}
