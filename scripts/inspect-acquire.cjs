const fs = require('fs');
const code = fs.readFileSync('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-MJOOGOQ6.js', 'utf8');

const regex = /(?:const|let|var)\s+([^=;]+=[^;]+);/g;
let m;
while ((m = regex.exec(code.slice(0, 3000))) !== null) {
  console.log(m[0]);
}
