const fs = require('fs');

const chunk = fs.readFileSync('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-2G7YCRAA.js', 'utf8');
console.log('chunk-2G7YCRAA.js size:', chunk.length);

// Let's find exports in chunk-2G7YCRAA.js
const exportsMatch = chunk.match(/export\s*\{[^}]+\}/);
console.log('chunk-2G7YCRAA exports:', exportsMatch ? exportsMatch[0] : 'none');

// Let's search for packet numbers or network calls in chunk-2G7YCRAA.js
const netCalls = chunk.match(/\b\d{3,4}\b/g);
console.log('3-4 digit numbers in chunk-2G7YCRAA:', Array.from(new Set(netCalls)).filter(n => parseInt(n) > 100 && parseInt(n) < 5000));

// Let's pretty-print chunk-2G7YCRAA.js as well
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

fs.writeFileSync('server/scripts/chunk-2G7YCRAA-pretty.js', beautify(chunk));
