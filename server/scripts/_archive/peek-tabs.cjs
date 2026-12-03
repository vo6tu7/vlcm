const fs = require('fs');

console.log('=== TAB LIST (Tabs 1, 2, 3) ===');
console.log(fs.readFileSync('server/scripts/tab_list_tt.js', 'utf8').slice(0, 2000));
