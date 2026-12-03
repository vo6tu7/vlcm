const fs = require('fs');
const path = require('path');

const srcDir = 'client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src';
const files = fs.readdirSync(srcDir);

for (const f of files) {
  if (!f.endsWith('.js')) continue;
  const content = fs.readFileSync(path.join(srcDir, f), 'utf8');
  if (content.includes('chunk-ZRPDO3P5.js')) {
    // find import statement
    const match = content.match(/import\s*\{([^}]+)\}\s*from\s*['"][^'"]*ZRPDO3P5[^'"]*['"]/);
    if (match) {
      console.log(`File ${f} imports from ZRPDO3P5: ${match[1]}`);
    }
  }
}
