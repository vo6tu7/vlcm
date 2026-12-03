const fs = require('fs');

const chk = fs.readFileSync('server/scripts/chunk-2G7YCRAA-decoded.js', 'utf8');
const mhd = fs.readFileSync('server/scripts/m-hoat-dong-decoded.js', 'utf8');

console.log('--- m-hoat-dong functions ---');
// Find functions in m-hoat-dong-decoded
const fnRegex = /function\s+([a-zA-Z0-9_$]+)\s*\(([^)]*)\)\s*\{/g;
let m;
while ((m = fnRegex.exec(mhd)) !== null) {
  const name = m[1];
  const args = m[2];
  const start = m.index;
  console.log(`function ${name}(${args}) at pos ${start}`);
}
