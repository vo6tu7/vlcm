const fs = require('fs');
const main = fs.readFileSync('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/main.js', 'utf8');
fs.writeFileSync('server/scripts/main-welfare-snippet.js', main.slice(1840000, 1845000));
console.log('Wrote snippet. Length 5000');
