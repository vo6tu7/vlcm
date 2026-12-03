import fs from 'fs';

const txt = fs.readFileSync('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/main.js', 'utf8');
const aIdx = txt.lastIndexOf('function a(){');
const bIdx = txt.lastIndexOf('function b(', aIdx);
const aEnd = txt.indexOf('export{', aIdx);

console.log('bIdx:', bIdx, 'aIdx:', aIdx, 'aEnd:', aEnd);
const bFunc = txt.substring(bIdx, aIdx);
const aFunc = txt.substring(aIdx, aEnd);

const fn = new Function(aFunc + '\n' + bFunc + '\nreturn b;');
const b = fn();

console.log('0x2652:', b(0x2652));
console.log('0xb96:', b(0xb96));
console.log('0x1797:', b(0x1797));
