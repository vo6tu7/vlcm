const fs = require('fs');
const content = fs.readFileSync('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-ZLY6HURM.js', 'utf8');
console.log('ZLY6HURM length:', content.length);

// Let's search for 553 / Active reader and 551 / Online reader
const lines = content.split('\n');
console.log('ZLY6HURM lines:', lines.length);
// print first 500 chars
console.log(content.slice(0, 1000));
