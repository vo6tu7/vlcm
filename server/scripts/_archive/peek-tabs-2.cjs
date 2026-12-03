const fs = require('fs');

console.log(fs.readFileSync('server/scripts/tab_list_tt.js', 'utf8').slice(2000, 5000));
