const fs = require('fs');
const content = fs.readFileSync('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/main.js', 'utf8');

const bIdx = content.indexOf('function b(c,d){');
const aIdx = content.lastIndexOf('function a(){', bIdx);
const arrStart = content.indexOf('=[', aIdx);
const arrEnd = content.indexOf('];a=function', arrStart);
const arrStr = content.slice(arrStart + 1, arrEnd + 1);
const arr = JSON.parse(arrStr.replace(/'/g, '"'));

function decode(l) {
  const m = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+/=';
  let n = '', o = '';
  for (let p = 0, q, r, s = 0; r = l.charAt(s++); ~r && (q = p % 4 ? q * 64 + r : r, p++ % 4) ? n += String.fromCharCode(255 & q >> (-2 * p & 6)) : 0) {
    r = m.indexOf(r);
  }
  for (let t = 0, u = n.length; t < u; t++) {
    o += '%' + ('00' + n.charCodeAt(t).toString(16)).slice(-2);
  }
  return decodeURIComponent(o);
}
function b(c) { return decode(arr[c - 0x15e]); }

// Find where "it-bag" or "it-slot" is handled in main.js
let idx = 0;
while ((idx = content.indexOf('it-slot', idx)) !== -1) {
  console.log('it-slot at', idx);
  console.log(content.slice(Math.max(0, idx - 50), idx + 200).replace(/b\((0x[0-9a-f]+)\)/g, (_, hex) => JSON.stringify(b(parseInt(hex, 16)))));
  idx += 7;
}
