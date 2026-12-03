const fs = require('fs');
const path = require('path');

const srcDir = 'client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src';
const files = fs.readdirSync(srcDir);

for (const file of files) {
  if (!file.endsWith('.js')) continue;
  const content = fs.readFileSync(path.join(srcDir, file), 'utf8');
  if (content.includes('daily:data') || content.includes('daily:hint') || content.includes('daily:open')) {
    console.log('File:', file);
    // Find snippets
    const lines = content.split('\n');
    lines.forEach((l, i) => {
      if (l.includes('daily:data') || l.includes('daily:hint') || l.includes('daily:open')) {
        console.log(`  ${l.slice(0, 150)}`);
      }
    });
  }
}
