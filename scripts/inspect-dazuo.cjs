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

const dzIdx = main.indexOf('name');
// Search for 'name\':b(0x...) or 'name\':\"dazuo\"
let targetIdx = -1;
for (let i = 0x15e; i < 0x15e + a().length; i++) {
  try {
    if (b(i) === 'dazuo') {
      console.log('dazuo string index in b(): 0x' + i.toString(16));
      targetIdx = main.indexOf(i.toString(16));
    }
  } catch (e) {}
}

const dzStart = main.indexOf("name':b(0x157)");
console.log('dzStart index:', dzStart);
const sliceStart = dzStart > 0 ? dzStart - 50 : 1057000;
const dzCode = main.slice(sliceStart, sliceStart + 5000);
const decoded = dzCode.replace(/b\((0x[0-9a-fA-F]+)\)/g, (m, hex) => {
  try {
    return JSON.stringify(b(parseInt(hex, 16)));
  } catch (e) {
    return m;
  }
});
console.log(decoded.slice(0, 3000));
