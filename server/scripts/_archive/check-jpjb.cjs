const fs = require('fs');

const code = fs.readFileSync('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-JPJB2LUO.js', 'utf8');
console.log('chunk-JPJB2LUO length:', code.length);

// Let's check exports
const m = code.match(/export\s*\{[^}]+\}/);
console.log('exports:', m ? m[0] : 'none');
