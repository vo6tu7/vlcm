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

// Search for strings like "Sử dụng" or "Dùng" in string table
for (let i = 0x15e; i < 0x15e + arr.length; i++) {
  try {
    const s = b(i);
    if (s === 'Sử dụng' || s === 'Dùng' || s === 'Mở' || s === 'Trang bị') {
      console.log('0x' + i.toString(16) + ':', s);
      // find occurrences of this hex in main.js
      const target = '0x' + i.toString(16);
      let idx = 0;
      while ((idx = content.indexOf(target, idx)) !== -1) {
        console.log('  at', idx, content.slice(Math.max(0, idx - 50), idx + 80).replace(/b\((0x[0-9a-f]+)\)/g, (_, hex) => JSON.stringify(b(parseInt(hex, 16)))));
        idx += target.length;
      }
    }
  } catch(e){}
}
