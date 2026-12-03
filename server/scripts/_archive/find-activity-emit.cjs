const fs = require('fs');
const path = require('path');

const srcDir = 'client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src';
const files = fs.readdirSync(srcDir);

for (const f of files) {
  if (!f.endsWith('.js')) continue;
  const content = fs.readFileSync(path.join(srcDir, f), 'utf8');
  if (content.includes('activity:data') || content.includes('activity:dot')) {
    console.log(`File ${f} mentions activity:data or activity:dot`);
    // print line
    content.split('\n').forEach(l => {
      if (l.includes('activity:data') || l.includes('activity:dot')) {
        console.log(' ', l.slice(0, 150));
      }
    });
  }
}
