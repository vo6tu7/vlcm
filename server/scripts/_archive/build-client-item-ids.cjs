// Builds the item definition sets the client needs at login.
// The full VCM goods table (4492) overflows the u16 packet frame, so the login
// catalog only carries items reachable without further requests; shop stock for
// other scenes is served on demand through the DefAsk packet (1663).
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '../..');
const tasks = require(path.join(root, 'server/data/tasks.json'));
const skills = require(path.join(root, 'server/data/skills.json'));
const questDrops = require(path.join(root, 'resolved-data/quest-drops.json'));

const always = new Set();
for (const t of tasks) {
  for (const o of t.objectives || []) if (o.kind === 3 && o.item) always.add(Number(o.item));
  for (const r of t.rewards || []) if (r.item) always.add(Number(r.item));
}
for (const d of skills) if (d.book > 0) always.add(Number(d.book));
for (const rule of questDrops) if (rule.item) always.add(Number(rule.item));

const shops = {};
const sceneDir = path.join(root, 'resolved-data/scene');
for (const file of fs.readdirSync(sceneDir).filter((f) => f.endsWith('.json'))) {
  const data = JSON.parse(fs.readFileSync(path.join(sceneDir, file), 'utf8'));
  const npcs = data.npcs || data;
  const ids = new Set();
  for (const n of npcs) {
    if (!n.shop) continue;
    for (const id of String(n.shop).split(',')) if (id) ids.add(Number(id));
  }
  if (ids.size) shops[file.replace(/\.json$/, '')] = [...ids].sort((a, b) => a - b);
}

const list = [...always].filter((id) => Number.isInteger(id) && id > 0).sort((a, b) => a - b);
fs.writeFileSync(path.join(root, 'resolved-data/client-item-ids.json'), JSON.stringify(list));
fs.writeFileSync(path.join(root, 'resolved-data/shop-items.json'), JSON.stringify(shops));
console.log(`always item ids ${list.length}, shop scenes ${Object.keys(shops).length}`);
