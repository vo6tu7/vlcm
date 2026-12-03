const fs = require('fs');

console.log('=== TAB ACTIVE (Tab 4: Năng động) ===');
console.log(fs.readFileSync('server/scripts/tab_active_ag.js', 'utf8').slice(0, 3000));
