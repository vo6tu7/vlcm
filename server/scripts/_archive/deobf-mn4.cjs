const fs = require('fs');
const vm = require('vm');

const code = fs.readFileSync('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-MN4IK5S6.js', 'utf8');

const fnBStart = code.indexOf('function b(){');
const fnBEnd = code.indexOf('return aQ;};return b();}') + 'return aQ;};return b();}'.length;
const fnCStart = code.indexOf('function c(a,d){');
let open = 0, fnCEnd = -1;
for (let i = fnCStart; i < code.length; i++) {
  if (code[i] === '{') open++;
  else if (code[i] === '}') {
    open--;
    if (open === 0) { fnCEnd = i + 1; break; }
  }
}

const harness = code.slice(fnBStart, fnBEnd) + '\n' + code.slice(fnCStart, fnCEnd) + '\nglobalThis.c = c;';
const ctx = { globalThis: {} };
vm.createContext(ctx);
vm.runInContext(harness, ctx);
const c = ctx.globalThis.c;

let replaced = code.replace(/\bc\((0x[0-9a-fA-F]+|\d+)(?:,\s*[^)]+)?\)/g, (m, k) => {
  try {
    return JSON.stringify(c(parseInt(k)));
  } catch (e) {
    return m;
  }
});

let pretty = '';
let indent = 0;
for (let i = 0; i < replaced.length; i++) {
  const ch = replaced[i];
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

fs.writeFileSync('server/scripts/chunk-MN4IK5S6-decoded.js', pretty);
console.log('Decoded MN4IK5S6 written! Length:', pretty.length);
