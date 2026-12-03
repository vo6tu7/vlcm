const fs = require('fs');

function beautify(code) {
  let res = '';
  let indent = 0;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    if (ch === '{' || ch === ';') {
      res += ch + '\n' + '  '.repeat(indent);
      if (ch === '{') indent++;
    } else if (ch === '}') {
      indent = Math.max(0, indent - 1);
      res += '\n' + '  '.repeat(indent) + ch + '\n' + '  '.repeat(indent);
    } else {
      res += ch;
    }
  }
  return res;
}

const raw = fs.readFileSync('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/m-hoat-dong-HJDLPEJF.js', 'utf8');
fs.writeFileSync('server/scripts/m-hoat-dong-pretty.js', beautify(raw));
console.log('Wrote pretty file. Length:', raw.length);

// Also search for all network/packet dispatch calls or references to chunks
const imports = raw.match(/import\s*\{[^}]+\}\s*from\s*['"][^'"]+['"]/g);
console.log('Imports:', imports);
