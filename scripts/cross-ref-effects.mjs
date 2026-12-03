import fs from 'fs';

const upstream = JSON.parse(fs.readFileSync('upstream_effects.json', 'utf8'));
const tables = JSON.parse(fs.readFileSync('tmp-vcm-data/tables.json', 'utf8'));

// Check each table in tables.json
for (const [tableName, tableData] of Object.entries(tables)) {
  const tableStr = JSON.stringify(tableData);
  const found = [];
  for (const id of upstream) {
    if (tableStr.includes(String(id))) {
      // Find where it appears
      found.push(id);
    }
  }
  if (found.length > 0) {
    console.log(`Table ${tableName}: found ${found.length} upstream effect IDs`);
    if (tableName.includes('buff') || tableName.includes('skill') || tableName.includes('guide')) {
      console.log(`  Sample IDs in ${tableName}:`, found.slice(0, 20));
    }
  }
}
