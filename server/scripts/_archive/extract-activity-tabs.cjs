const fs = require('fs');

const mhd = fs.readFileSync('server/scripts/m-hoat-dong-decoded.js', 'utf8');
const chk = fs.readFileSync('server/scripts/chunk-2G7YCRAA-decoded.js', 'utf8');

console.log('--- Analyzing chunk-2G7YCRAA-decoded.js ---');
// Find tables, constants, methods
const linesChk = chk.split('\n');
console.log('chk lines:', linesChk.length);

console.log('--- Analyzing m-hoat-dong-decoded.js ---');
const linesMhd = mhd.split('\n');
console.log('mhd lines:', linesMhd.length);

// Let's search for tab references or titles
linesMhd.forEach((l, i) => {
  if (l.includes('Năng động') || l.includes('BOSS') || l.includes('đăng nhập') || l.includes('active') || l.includes('boss') || l.includes('online') || l.includes('daily') || l.includes('instance') || l.includes('pk')) {
    console.log(`Line ${i}: ${l.trim().slice(0, 120)}`);
  }
});
