const fs = require('fs');
const main = fs.readFileSync('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/main.js', 'utf8');

const aIdx = main.indexOf('function a(){');
let depth = 0, aEnd = -1;
for (let i = aIdx; i < main.length; i++) {
  if (main[i] === '{') depth++;
  else if (main[i] === '}') { depth--; if (depth === 0) { aEnd = i + 1; break; } }
}
const aStr = main.slice(aIdx, aEnd);
const bIdx = main.indexOf('function b(c,d){');
depth = 0; let bEnd = -1;
for (let i = bIdx; i < main.length; i++) {
  if (main[i] === '{') depth++;
  else if (main[i] === '}') { depth--; if (depth === 0) { bEnd = i + 1; break; } }
}
const bStr = main.slice(bIdx, bEnd);
const fn = new Function(aStr + '\n' + bStr + '\n return { a, b };');
const { a, b } = fn();

const found = [];
for (let i = 0x15e; i < 0x15e + a().length; i++) {
  try {
    const s = b(i);
    if (s.includes('坐') || s.includes('thiền') || s.includes('dazuo') || s.includes('dz-') || s.startsWith('eid100') || s.startsWith('eid101')) {
      found.push({ hex: '0x' + i.toString(16), s });
    }
  } catch (e) {}
}
console.log('Decoded matching strings count:', found.length);
console.log(JSON.stringify(found, null, 2));
