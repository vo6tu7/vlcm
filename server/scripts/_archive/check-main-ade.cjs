const fs = require('fs');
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
const vm = require('vm');
const harness = fnAMatch[0] + '\n' + main.slice(fnBStart, fnBEnd) + '\nglobalThis.b = b;';
const ctx = { globalThis: {} };
vm.createContext(ctx);
vm.runInContext(harness, ctx);

[0x26dc, 0xea8, 0x14f4, 0x21f6, 0x1d64, 0x2b43, 0x1f35, 0x1e18, 0x291f, 0x17e2, 0x399, 0x1601].forEach(k => {
  try {
    console.log('0x' + k.toString(16), '=>', ctx.globalThis.b(k));
  } catch (e) {
    console.log('0x' + k.toString(16), '=> err', e.message);
  }
});
