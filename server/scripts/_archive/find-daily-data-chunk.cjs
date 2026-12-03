const fs = require('fs');
const path = require('path');
const vm = require('vm');

const srcDir = 'client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src';
const files = fs.readdirSync(srcDir);

for (const f of files) {
  if (!f.endsWith('.js')) continue;
  const content = fs.readFileSync(path.join(srcDir, f), 'utf8');
  // check if string array function exists
  const fnAMatch = content.match(/function\s+a\s*\(\)\s*\{const\s+[a-zA-Z0-9_$]+\s*=\s*\[([\s\S]*?)\];\s*a\s*=\s*function/);
  if (!fnAMatch) continue;
  
  // Quick check: does the array contain base64 string that decodes to daily:data?
  // Let's decode fnA and fnB
  let fnBStart = content.indexOf('function b(c,d){');
  let fnDecName = 'b';
  if (fnBStart === -1) {
    fnBStart = content.indexOf('function c(d,e){');
    fnDecName = 'c';
  }
  if (fnBStart === -1) continue;

  let open = 0;
  let fnBEnd = -1;
  for (let i = fnBStart; i < content.length; i++) {
    if (content[i] === '{') open++;
    else if (content[i] === '}') {
      open--;
      if (open === 0) {
        fnBEnd = i + 1;
        break;
      }
    }
  }
  if (fnBEnd === -1) continue;

  try {
    const harness = fnAMatch[0] + '\n' + content.slice(fnBStart, fnBEnd) + `\nglobalThis.__dec = ${fnDecName};`;
    const ctx = { globalThis: {} };
    vm.createContext(ctx);
    vm.runInContext(harness, ctx);
    const dec = ctx.globalThis.__dec;

    // Check if dec produces 'daily:data'
    // Let's sample indices
    for (let idx = 0; idx < 5000; idx++) {
      try {
        const val = dec(idx);
        if (val === 'daily:data') {
          console.log(`File ${f} decodes daily:data at index ${idx}!`);
          break;
        }
      } catch (e) {}
    }
  } catch (e) {}
}
