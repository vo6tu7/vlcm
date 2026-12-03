const fs = require('fs');
const path = require('path');

const srcDir = 'client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src';
const files = fs.readdirSync(srcDir);

const pkts = [0x3ca, 0x3cb, 0x3cc, 0x3cd, 0x3ce, 970, 971, 972, 973, 974];

for (const file of files) {
  if (!file.endsWith('.js')) continue;
  const content = fs.readFileSync(path.join(srcDir, file), 'utf8');
  for (const p of [0x3ca, 0x3cb, 0x3cc, 0x3cd, 0x3ce]) {
    const hex = '0x' + p.toString(16);
    const dec = p.toString();
    if (content.includes(hex) || content.includes(dec)) {
      console.log(`Found ${hex} / ${dec} in ${file}`);
    }
  }
}
