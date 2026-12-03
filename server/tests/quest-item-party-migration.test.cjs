const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { migrate, QUEST_ITEM_PARTIES } = require('../../scripts/migrate-fix-quest-item-party.cjs');

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mct-quest-party-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const dataFile = path.join(directory, 'task-items.json'), sourceFile = path.join(directory, 'goods.json');
  const rows = Object.keys(QUEST_ITEM_PARTIES).map(key => ({ id: Number(key), name: 'Fixture ' + key,
    kind: 2, position: Number(key) < 103000 ? 1 : 3, attack: 35, presetStars: [1, 1, 1] }));
  const data = { source: 'fixture', capturedAt: 'unchanged', items: [...rows, { id: 999, party: 0, name: 'Unrelated' }] };
  const source = rows.map(item => ({ ...item, party: QUEST_ITEM_PARTIES[item.id] }));
  const write = () => {
    fs.writeFileSync(dataFile, JSON.stringify(data, null, 1).replace(/\n/g, '\r\n') + '\r\n');
    fs.writeFileSync(sourceFile, JSON.stringify(source));
  };
  write();
  const logs = [], run = () => migrate({ dataFile, sourceFile, log: text => logs.push(text) });
  return { directory, dataFile, sourceFile, data, source, logs, write, run,
    read: () => JSON.parse(fs.readFileSync(dataFile, 'utf8')),
    backups: () => fs.readdirSync(directory).filter(name => name.includes('.party-backup-')) };
}

test('quest-party migration adds exactly eight party fields, preserves all other data and backs up exact bytes', t => {
  const s = fixture(t), original = fs.readFileSync(s.dataFile), expected = structuredClone(s.data);
  const state = path.join(s.directory, 'state.json'); fs.writeFileSync(state, '{"roles":[{"id":1}]}');
  const stateBefore = fs.readFileSync(state);
  const result = s.run();
  for (const item of expected.items) if (QUEST_ITEM_PARTIES[item.id]) item.party = QUEST_ITEM_PARTIES[item.id];
  assert.equal(result.changed, 8); assert.deepEqual(s.read(), expected);
  assert.deepEqual(fs.readFileSync(result.backupFile), original);
  assert.deepEqual(fs.readFileSync(state), stateBefore);
  assert.equal(s.backups().length, 1);
  assert.equal(fs.readFileSync(s.dataFile, 'utf8').replace(/\r\n/g, '').includes('\n'), false, 'preserve CRLF formatting');
  for (const [id, party] of Object.entries(QUEST_ITEM_PARTIES)) {
    assert.ok(s.logs.some(line => line.includes('id=' + id) && line.includes('BEFORE party=<missing> AFTER party=' + party)));
  }
});

test('quest-party migration is idempotent and never rewrites the catalog or backup on a second run', t => {
  const s = fixture(t), first = s.run(), before = fs.readFileSync(s.dataFile), mtime = fs.statSync(s.dataFile).mtimeMs;
  const second = s.run();
  assert.equal(second.changed, 0); assert.equal(second.backupFile, null);
  assert.deepEqual(fs.readFileSync(s.dataFile), before); assert.equal(fs.statSync(s.dataFile).mtimeMs, mtime);
  assert.deepEqual(s.backups(), [path.basename(first.backupFile)]);
});

test('quest-party migration corrects a wrong existing party without altering any other record', t => {
  const s = fixture(t);
  for (const item of s.data.items) if (QUEST_ITEM_PARTIES[item.id]) item.party = QUEST_ITEM_PARTIES[item.id];
  s.data.items[0].party = 4; s.write();
  assert.equal(s.run().changed, 1); assert.equal(s.read().items[0].party, 1);
});

test('quest-party migration validates every target before writing: missing last item leaves original untouched', t => {
  const s = fixture(t); s.data.items = s.data.items.filter(item => item.id !== 103141); s.write();
  const before = fs.readFileSync(s.dataFile);
  assert.throws(s.run, /103141/); assert.deepEqual(fs.readFileSync(s.dataFile), before); assert.equal(s.backups().length, 0);
});

test('quest-party migration rejects duplicate target definitions without writes', t => {
  const s = fixture(t); s.data.items.push({ ...s.data.items[0] }); s.write();
  const before = fs.readFileSync(s.dataFile);
  assert.throws(s.run, /exactly one/); assert.deepEqual(fs.readFileSync(s.dataFile), before); assert.equal(s.backups().length, 0);
});

test('quest-party migration rejects a source conflicting with the audited mapping before any backup or write', t => {
  const s = fixture(t); s.source[0].party = 3; s.write();
  const before = fs.readFileSync(s.dataFile);
  assert.throws(s.run, /audited mapping/); assert.deepEqual(fs.readFileSync(s.dataFile), before); assert.equal(s.backups().length, 0);
});

test('quest-party migration CLI accepts isolated data/source paths and emits before/after audit records', t => {
  const s = fixture(t), script = path.resolve(__dirname, '../../scripts/migrate-fix-quest-item-party.cjs');
  const result = spawnSync(process.execPath, [script, '--data', s.dataFile, '--source', s.sourceFile], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /BACKUP /); assert.match(result.stdout, /changed=8/);
  assert.equal(result.stdout.split('\n').filter(line => line.includes('BEFORE party=')).length, 8);
  for (const item of s.read().items) if (QUEST_ITEM_PARTIES[item.id]) assert.equal(item.party, QUEST_ITEM_PARTIES[item.id]);
});
