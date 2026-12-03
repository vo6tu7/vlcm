const fs = require('fs');
const path = require('path');

const srcDir = 'client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src';
const files = fs.readdirSync(srcDir);

// Target packet IDs in hex or decimal
// 950 = 0x3b6, 951 = 0x3b7, 952 = 0x3b8, 970 = 0x3ca, 971 = 0x3cb, 972 = 0x3cc
const targets = [950, 951, 952, 953, 954, 955, 960, 970, 971, 972, 973, 974, 975, 0x3b6, 0x3b7, 0x3b8, 0x3ca, 0x3cb, 0x3cc];
const hexTargets = targets.map(t => '0x' + t.toString(16));

for (const file of files) {
  if (!file.endsWith('.js')) continue;
  const content = fs.readFileSync(path.join(srcDir, file), 'utf8');
  for (const t of targets) {
    const decStr = t.toString();
    const hexStr = '0x' + t.toString(16);
    if (content.includes(decStr) || content.includes(hexStr)) {
      // Check if it's in a packet dispatch context
      const regex = new RegExp(`(?:case\\s+)?(?:${decStr}|${hexStr})\\b`);
      if (regex.test(content)) {
        console.log(`File ${file} has match for ${t} (${hexStr})`);
        break;
      }
    }
  }
}
