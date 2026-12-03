const fs = require('fs');
const path = require('path');

const srcDir = 'client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src';
const files = fs.readdirSync(srcDir);

for (const f of files) {
  if (!f.endsWith('.js')) continue;
  const content = fs.readFileSync(path.join(srcDir, f), 'utf8');
  if (content.includes('0x229') || content.includes('553')) {
    console.log(`File ${f} has 0x229 / 553`);
  }
}
