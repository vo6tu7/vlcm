const fs = require('fs');
const path = require('path');

const srcDir = 'client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src';
const files = fs.readdirSync(srcDir);

for (const f of files) {
  if (!f.endsWith('.js')) continue;
  const content = fs.readFileSync(path.join(srcDir, f), 'utf8');
  if (content.includes('chunk-JPJB2LUO.js')) {
    console.log(`File ${f} imports chunk-JPJB2LUO.js`);
  }
}
