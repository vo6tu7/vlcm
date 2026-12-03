import fs from 'fs';

const tables = JSON.parse(fs.readFileSync('tmp-vcm-data/tables.json', 'utf8'));
const effectIds = new Set();
for (const [k, v] of Object.entries(tables)) {
  const str = typeof v === 'string' ? v : JSON.stringify(v);
  const m = str.match(/effect[a-zA-Z0-9_]*["':\s]+(\d+)/g);
  if (m) {
    for (const match of m) {
      const numMatch = match.match(/\d+/);
      if (numMatch) {
        const val = parseInt(numMatch[0]);
        if (val > 0 && val < 100000) effectIds.add(val);
      }
    }
  }
}
console.log('Total effect IDs found in tables.json:', effectIds.size);
const sorted = Array.from(effectIds).sort((a,b) => a - b);
console.log('Sample IDs:', sorted.slice(0, 100));
