const fs = require('fs');
const path = require('path');

function search(dir, terms) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== '.git') search(full, terms);
    } else {
      try {
        const c = fs.readFileSync(full, 'utf8');
        for (const t of terms) {
          if (c.includes(t)) {
            console.log('Found [' + t + '] in ' + full);
          }
        }
      } catch (e) {}
    }
  }
}

search('.', ['PK nhiệt huyết', 'Thông tin BOSS', 'Thợ Săn Chuột', 'Thời gian x2']);
