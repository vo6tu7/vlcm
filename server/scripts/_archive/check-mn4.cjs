const fs = require('fs');
const content = fs.readFileSync('client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-MN4IK5S6.js', 'utf8');
console.log('chunk-MN4IK5S6.js length:', content.length);

// Let's find references to A.
const matches = content.match(/A\[[^\]]+\]|A\.[a-zA-Z0-9_$]+/g);
console.log('A references in MN4IK5S6:', matches);
