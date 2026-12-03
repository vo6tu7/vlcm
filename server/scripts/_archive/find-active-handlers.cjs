const fs = require('fs');
const main = fs.readFileSync('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/main.js', 'utf8');

// Search for 0x229 (553 - Active) in main.js
let pos = 0;
while ((pos = main.indexOf('0x229', pos)) !== -1) {
  console.log('0x229 at', pos, ':', main.slice(pos - 50, pos + 250));
  pos += 1;
}

// Search for 0x227 (551 - Online) in main.js
pos = 0;
while ((pos = main.indexOf('0x227', pos)) !== -1) {
  console.log('0x227 at', pos, ':', main.slice(pos - 50, pos + 250));
  pos += 1;
}
