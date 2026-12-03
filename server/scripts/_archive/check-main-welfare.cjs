const fs = require('fs');
const main = fs.readFileSync('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/main.js', 'utf8');

// Search for ActiveInfo (0x218) and OnlineInfo (0x215)
console.log('ActiveInfo in main:', main.includes('0x218') || main.includes('ActiveInfo'));
console.log('OnlineInfo in main:', main.includes('0x215') || main.includes('OnlineInfo'));
