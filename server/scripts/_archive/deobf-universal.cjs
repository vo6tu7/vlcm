const fs = require('fs');
const vm = require('vm');

function deobfFile(filePath, outPath) {
  const code = fs.readFileSync(filePath, 'utf8');

  const fnAMatch = code.match(/function\s+a\s*\(\)\s*\{const\s+[a-zA-Z0-9_$]+\s*=\s*\[[\s\S]*?a\s*=\s*function\s*\(\)\s*\{return\s+[a-zA-Z0-9_$]+;\s*\};\s*return\s+a\(\);\s*\}/);
  
  let fnBStart = code.indexOf('function b(c,d){');
  let fnDecName = 'b';
  if (fnBStart === -1) {
    fnBStart = code.indexOf('function c(d,e){');
    fnDecName = 'c';
  }
  if (fnBStart === -1) {
    const m = code.match(/function\s+([a-zA-Z0-9_$]+)\s*\([a-zA-Z0-9_$,\s]+\)\s*\{\s*[a-zA-Z0-9_$]+\s*=\s*[a-zA-Z0-9_$]+-0x/);
    if (m) {
      fnBStart = code.indexOf(m[0]);
      fnDecName = m[1];
    }
  }

  let open = 0;
  let fnBEnd = -1;
  for (let i = fnBStart; i < code.length; i++) {
    if (code[i] === '{') open++;
    else if (code[i] === '}') {
      open--;
      if (open === 0) {
        fnBEnd = i + 1;
        break;
      }
    }
  }

  const fnBMatchStr = code.slice(fnBStart, fnBEnd);

  console.log(filePath, 'fnA found:', !!fnAMatch, 'fnDecName:', fnDecName, 'fnB found:', fnBEnd !== -1);
  if (!fnAMatch || fnBEnd === -1) return;

  const harness = fnAMatch[0] + '\n' + fnBMatchStr + '\nglobalThis.__dec = ' + fnDecName + ';';
  const ctx = { globalThis: {} };
  vm.createContext(ctx);
  vm.runInContext(harness, ctx);
  const dec = ctx.globalThis.__dec;

  let replaced = 0;
  let result = code.replace(new RegExp('\\b' + fnDecName + '\\s*\\((0x[0-9a-fA-F]+|\\d+)(?:,\\s*[^)]+)?\\)', 'g'), (m, arg1) => {
    try {
      const val = dec(parseInt(arg1));
      replaced++;
      return JSON.stringify(val);
    } catch (e) {
      return m;
    }
  });

  let pretty = '';
  let indent = 0;
  for (let i = 0; i < result.length; i++) {
    const ch = result[i];
    if (ch === '{' || ch === ';') {
      pretty += ch + '\n' + '  '.repeat(indent);
      if (ch === '{') indent++;
    } else if (ch === '}') {
      indent = Math.max(0, indent - 1);
      pretty += '\n' + '  '.repeat(indent) + ch + '\n' + '  '.repeat(indent);
    } else {
      pretty += ch;
    }
  }

  fs.writeFileSync(outPath, pretty);
  console.log('Wrote to', outPath);
}

deobfFile('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-ZLY6HURM.js', 'server/scripts/chunk-ZLY6HURM-decoded.js');
