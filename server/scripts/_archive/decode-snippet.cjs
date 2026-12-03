const fs = require('fs');
const vm = require('vm');
const main = fs.readFileSync('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/main.js', 'utf8');

const fnAMatch = main.match(/function\s+a\s*\(\)\s*\{const\s+[a-zA-Z0-9_$]+\s*=\s*\[[\s\S]*?a\s*=\s*function\s*\(\)\s*\{return\s+[a-zA-Z0-9_$]+;\s*\};\s*return\s+a\(\);\s*\}/);
let fnBStart = main.indexOf('function b(c,d){');
let fnBEnd = -1;
let open = 0;
for (let i = fnBStart; i < main.length; i++) {
  if (main[i] === '{') open++;
  else if (main[i] === '}') {
    open--;
    if (open === 0) {
      fnBEnd = i + 1;
      break;
    }
  }
}
const harness = fnAMatch[0] + '\n' + main.slice(fnBStart, fnBEnd) + '\nglobalThis.b = b;';
const ctx = { globalThis: {} };
vm.createContext(ctx);
vm.runInContext(harness, ctx);
const b = ctx.globalThis.b;

let snippet = fs.readFileSync('server/scripts/main-welfare-snippet.js', 'utf8');
let replaced = snippet.replace(/b\((0x[0-9a-fA-F]+|\d+)\)/g, (m, k) => {
  try {
    return JSON.stringify(b(parseInt(k)));
  } catch (e) {
    return m;
  }
});
fs.writeFileSync('server/scripts/main-welfare-snippet-decoded.js', replaced);
console.log('Decoded snippet wrote');
