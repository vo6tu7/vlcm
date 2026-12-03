const fs = require('fs');
const content = fs.readFileSync('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-YONW573M.js', 'utf8');

const bIdx = content.indexOf('function c(b,d){');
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
const offsetMatch = content.match(/b=b-(0x[0-9a-f]+)/);
const baseOff = offsetMatch ? parseInt(offsetMatch[1], 16) : 0;
function c(b) { return decode(arr[b - baseOff]); }

const deobf = content.replace(/c\((0x[0-9a-f]+)\)/g, (_, hex) => JSON.stringify(c(parseInt(hex, 16))));
fs.writeFileSync('server/scripts/deobf-yonw.js', deobf);
console.log('Saved deobf-yonw.js, length:', deobf.length);
