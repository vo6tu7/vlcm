const fs = require('fs');

const mhd = fs.readFileSync('server/scripts/m-hoat-dong-decoded.js', 'utf8');

function extractFn(name, startPos, endPos) {
  const code = mhd.slice(startPos, endPos);
  fs.writeFileSync(`server/scripts/tab_${name}.js`, code);
  console.log(`Wrote tab_${name}.js (${code.length} chars)`);
}

extractFn('boss_Jn', 9070, 13906);
extractFn('list_tt', 13906, 21052);
extractFn('active_ag', 21052, 25581);
extractFn('online_ah', 25581, 30873);
extractFn('main_ai', 30873, mhd.length);
