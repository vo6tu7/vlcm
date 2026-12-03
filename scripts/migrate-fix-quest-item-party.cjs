const fs = require('node:fs');
const path = require('node:path');

// Cross-checked against raw goods-table.json and resolved-data/vcm-goods.json.
const QUEST_ITEM_PARTIES = Object.freeze({
  101111: 1, 101121: 2, 101131: 3, 101141: 4,
  103111: 1, 103121: 2, 103131: 3, 103141: 4,
});

function migrate({ dataFile = path.join(__dirname, '../resolved-data/task-items.json'),
  sourceFile = path.join(__dirname, '../resolved-data/vcm-goods.json'), log = console.log } = {}) {
  dataFile = path.resolve(dataFile); sourceFile = path.resolve(sourceFile);
  const original = fs.readFileSync(dataFile), text = original.toString('utf8');
  const data = JSON.parse(text), source = JSON.parse(fs.readFileSync(sourceFile, 'utf8'));
  if (!Array.isArray(data.items) || !Array.isArray(source)) throw Error('Invalid item catalog shape');
  const rows = [];
  // Validate every source/target before changing data or creating a backup.
  for (const [key, party] of Object.entries(QUEST_ITEM_PARTIES)) {
    const id = Number(key), target = data.items.filter(d => d.id === id), reference = source.filter(d => d.id === id);
    if (target.length !== 1 || reference.length !== 1) throw Error(`Item ${id}: expected exactly one target and source definition`);
    const item = target[0], raw = reference[0];
    if (raw.party !== party || item.kind !== 2 || raw.kind !== 2 || item.name !== raw.name || item.position !== raw.position) {
      throw Error(`Item ${id}: source party or equipment identity does not match the audited mapping`);
    }
    rows.push({ item, party, before: item.party });
  }
  const changed = rows.filter(r => r.before !== r.party).length;
  const audit = () => {
    for (const { item, party, before } of rows) {
      log(`[quest-item-party] id=${item.id} name=${JSON.stringify(item.name)} BEFORE party=${before === undefined ? '<missing>' : JSON.stringify(before)} AFTER party=${party}`);
    }
  };
  if (!changed) {
    audit(); log('[quest-item-party] changed=0; already correct; no write or new backup');
    return { changed: 0, backupFile: null, dataFile };
  }
  for (const { item, party } of rows) item.party = party;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const indent = text.match(/\r?\n([ \t]+)"/)?.[1] || ' ';
  const output = JSON.stringify(data, null, indent).replace(/\n/g, eol) + (text.endsWith('\n') ? eol : '');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = `${dataFile}.party-backup-${stamp}-${process.pid}`;
  const temporary = `${backupFile}.tmp`;
  fs.copyFileSync(dataFile, backupFile, fs.constants.COPYFILE_EXCL);
  if (!fs.readFileSync(backupFile).equals(original)) throw Error('Backup differs from the original catalog');
  log(`[quest-item-party] BACKUP ${backupFile}`);
  let created = false;
  try {
    fs.writeFileSync(temporary, output, { flag: 'wx', mode: fs.statSync(dataFile).mode });
    created = true;
    if (!fs.readFileSync(dataFile).equals(original)) throw Error('Catalog changed during migration; original left untouched');
    fs.renameSync(temporary, dataFile);
    created = false;
  } finally {
    if (created) fs.unlinkSync(temporary);
  }
  audit(); log(`[quest-item-party] changed=${changed}; wrote ${dataFile}`);
  return { changed, backupFile, dataFile };
}

if (require.main === module) {
  try {
    const options = {}, args = process.argv.slice(2);
    for (let i = 0; i < args.length; i += 2) {
      if (!['--data', '--source'].includes(args[i]) || !args[i + 1] || args[i + 1].startsWith('--')) {
        throw Error('Usage: node scripts/migrate-fix-quest-item-party.cjs [--data file] [--source file]');
      }
      options[args[i] === '--data' ? 'dataFile' : 'sourceFile'] = args[i + 1];
    }
    migrate(options);
  } catch (error) {
    console.error('[quest-item-party] ERROR ' + error.message);
    process.exitCode = 1;
  }
}

module.exports = { migrate, QUEST_ITEM_PARTIES };
