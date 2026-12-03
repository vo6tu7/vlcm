// Converts the captured play.volamcm.com tables into local server catalogs.
// Source dump: tmp-vcm-data/vcm-tables (see reference-vcm-data memory).
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '../..');
const src = process.env.VCM_TABLES || path.join(root, 'tmp-vcm-data/vcm-tables');
const read = (name) => JSON.parse(fs.readFileSync(path.join(src, name + '.json'), 'utf8'));
const write = (rel, data) =>
  fs.writeFileSync(path.join(root, rel), JSON.stringify(data, null, 2) + '\n');

const taskTable = Object.values(read('task-table').tasks);
const skillTable = read('skill-table');
const npcTable = Object.values(read('npc-table').npcs);
const sceneTable = read('scene-table');
const goodsTable = read('goods-table');
const dialogTable = Object.values(read('task-dialog-table').dialogs);
const monsterPoints = read('monster-point-table');

const npcById = new Map(npcTable.map((n) => [Number(n.id), n]));
const goodsById = new Map(Object.entries(goodsTable).map(([id, g]) => [Number(id), g]));
const localTasks = JSON.parse(fs.readFileSync(path.join(root, 'server/data/tasks.json'), 'utf8'));
const localSkills = JSON.parse(fs.readFileSync(path.join(root, 'server/data/skills.json'), 'utf8'));

const sceneFiles = new Map();
for (const file of fs.readdirSync(path.join(root, 'resolved-data/scene'))) {
  const data = JSON.parse(fs.readFileSync(path.join(root, 'resolved-data/scene', file), 'utf8'));
  sceneFiles.set(Number(data.id), { file, data });
}
const sceneName = (id) =>
  sceneFiles.get(Number(id))?.data.name || sceneTable[id]?.name || '';

const functionTasks = new Map();
for (const npc of npcTable)
  for (const id of String(npc.function_task || '').split(',').filter(Boolean))
    if (!functionTasks.has(Number(id))) functionTasks.set(Number(id), Number(npc.id));

function npcRef(id) {
  const npc = npcById.get(Number(id));
  if (!npc) return { id: Number(id) || 0, name: '', sceneId: 0, sceneName: '', x: 0, y: 0 };
  return {
    id: Number(npc.id),
    name: npc.name,
    sceneId: Number(npc.sceneid) || 0,
    sceneName: sceneName(npc.sceneid),
    x: Number(npc.x) || 0,
    y: Number(npc.y) || 0,
  };
}

function parseRef(value) {
  const [id, count, name, loc] = String(value).split('#');
  const [scene, x, y, dis] = String(loc || '').split('_').map(Number);
  return {
    id: Number(id) || 0,
    need: Number(count) || 1,
    name: name || '',
    sceneId: scene || 0,
    sceneName: scene ? sceneName(scene) : '',
    x: x || 0,
    y: y || 0,
    dis: dis || 0,
  };
}

function monsterIdFor(name, sceneId) {
  const wanted = String(name || '').trim().toLowerCase();
  if (!wanted) return 0;
  const rows = (monsterPoints[sceneId] || []).filter((p) => p.name);
  const exact = rows.find((p) => p.name.trim().toLowerCase() === wanted);
  if (exact) return exact.monsterId;
  const partial = rows.find(
    (p) => p.name.toLowerCase().includes(wanted) || wanted.includes(p.name.toLowerCase()),
  );
  return partial ? partial.monsterId : 0;
}

function linkMonster(text, fallbackScene) {
  const link = String(text || '').match(
    /link#scene:\s*(\d+),x:\s*(-?\d+),y:\s*(-?\d+),dis:\s*\d+,npc:\s*-1\}([^{]+)\{\/link/,
  );
  if (!link) return null;
  const sceneId = Number(link[1]) || fallbackScene || 0;
  const name = link[4].trim();
  return { name, sceneId, x: Number(link[2]) || 0, y: Number(link[3]) || 0, cfgId: monsterIdFor(name, sceneId) };
}

function talkedMonster(task, fallbackScene) {
  const text = task.taskTargetDes || '';
  const match = text.match(/(?:Tiêu diệt|Đánh bại|đánh bại|giết|diệt)\s+(.+?)(?:\s+nhận|$)/i);
  if (!match) return null;
  const name = match[1].trim();
  return { name, sceneId: fallbackScene, cfgId: monsterIdFor(name, fallbackScene) };
}

function linkedNpc(text) {
  for (const match of String(text || '').matchAll(/npc:\s*(\d+)\}/g))
    if (Number(match[1]) > 0) return Number(match[1]);
  return 0;
}

function dialogsFor(taskId) {
  const out = [];
  for (const row of dialogTable.filter((d) => Number(d.taskId) === taskId)) {
    const npc = npcRef(row.npcId);
    const pages = [];
    let page = null;
    for (const talk of row.talks || []) {
      if (Number(talk.talkType) === 1) {
        page = {
          speakerId: npc.id,
          speakerName: npc.name,
          speakerIcon: Number(npcById.get(npc.id)?.npc_big_icon) || 0,
          text: talk.talk || '',
          reply: '',
        };
        pages.push(page);
      } else if (page && !page.reply) {
        page.reply = talk.talk || '';
      }
    }
    if (pages.length) out.push({ type: Number(row.dialogType) || 1, npcId: npc.id, pages });
  }
  return out;
}

function objectivesFor(task) {
  const out = [];
  const sceneOf = (ref) => ref.sceneId || 0;
  for (const part of String(task.targetMonster || '').split(',').filter(Boolean)) {
    const ref = parseRef(part);
    if (ref.id > 0) out.push({ kind: 1, ...ref });
  }
  for (const part of String(task.targetGoods || '').split(',').filter(Boolean)) {
    const ref = parseRef(part);
    if (ref.id > 0) out.push({ kind: 3, ...ref });
  }
  for (const part of String(task.targetNpc || '').split(',').filter(Boolean)) {
    const ref = npcRef(part);
    if (ref.id > 0 && ref.sceneId) out.push({ kind: 2, id: ref.id, need: 1, name: ref.name, sceneId: ref.sceneId, sceneName: ref.sceneName, x: ref.x, y: ref.y });
  }
  for (const part of String(task.targetHorse || '').split(',').filter(Boolean)) {
    const ref = parseRef(part);
    if (ref.id > 0) out.push({ kind: 8, ...ref });
  }
  for (const part of String(task.targetShopping || '').split(',').filter(Boolean)) {
    const ref = parseRef(part);
    if (ref.id > 0) out.push({ kind: 3, ...ref, need: ref.need || 1 });
  }
  if (!out.length && Number(task.type) === 6) {
    const hint = parseRef(String(task.targetGoods || '').split(',')[0] || '');
    const sceneId = hint.sceneId || linkedNpcScene(task);
    const monster = linkMonster(task.unEndDes, sceneId) || talkedMonster(task, sceneId);
    if (monster?.cfgId) {
      out.push({
        kind: 1,
        id: monster.cfgId,
        need: Number(task.loopMaxCount) || 1,
        name: monster.name,
        sceneId: monster.sceneId,
        sceneName: sceneName(monster.sceneId),
        x: monster.x,
        y: monster.y,
      });
    }
  }
  return out;
}

function linkedNpcScene(task) {
  const npc = linkedNpc(task.unEndDes) || linkedNpc(task.publishDes);
  return npc ? npcRef(npc).sceneId : 0;
}

function rewardsFor(task) {
  const out = [];
  for (const part of String(task.goods || '').split(',').filter(Boolean)) {
    const [id, count, party] = part.split('#').map(Number);
    const good = goodsById.get(id);
    out.push({
      id,
      count: count || 1,
      party: party || 0,
      name: good?.name || '',
      icon: Number(good?.icon) || 0,
    });
  }
  return out;
}

function convertTask(task) {
  const id = Number(task.id);
  const begin = Number(task.beginNpc) || 0;
  const end = Number(task.endNpc) || 0;
  const target = Number(task.targetNpc) || 0;
  const accept = begin > 0 && npcById.has(begin) ? begin : functionTasks.get(id) || end || target || 0;
  const finish = end > 0 && npcById.has(end) ? end : accept;
  return {
    id,
    type: Number(task.type) || 1,
    name: task.name || '',
    level: Number(task.receptionLevel) || 0,
    upLevel: Number(task.receptionUpLevel) || 0,
    endLevel: Number(task.endTaskLevel) || 0,
    canAbandon: String(task.islost) === '1',
    premise: Number(task.premiseTask) || 0,
    acceptNpc: npcRef(accept),
    endNpc: npcRef(finish),
    exp: Number(task.experience) || 0,
    copper: Number(task.copper) || 0,
    rewards: rewardsFor(task),
    objectives: objectivesFor(task),
    publishDes: task.publishDes || '',
    unEndDes: task.unEndDes || '',
    endDes: task.endDes || '',
    targetDes: task.taskTargetDes || '',
    dialogs: dialogsFor(id),
    ...(String(task.isRepeat) === '1' ? { repeatMs: 0 } : {}),
  };
}

function dropRulesFor(defs) {
  const rules = new Map();
  const add = (sceneId, cfgId, item, name) => {
    if (!sceneId || !cfgId || !item) return;
    const key = `${sceneId}:${cfgId}:${item}`;
    if (!rules.has(key)) rules.set(key, { sceneId, cfgId, item, name });
  };
  for (const task of defs) {
    for (const objective of task.objectives.filter((o) => o.kind === 3)) {
      const good = goodsById.get(objective.id);
      const hint = objective.sceneId;
      let monster = linkMonster(task.unEndDes, hint) || linkMonster(task.publishDes, hint) || talkedMonster(task, hint);
      if (monster?.cfgId) {
        add(monster.sceneId || hint, monster.cfgId, objective.id, good?.name || objective.name);
        continue;
      }
      if (String(task.taskTargetDes || task.unEndDes || '').includes('mua')) continue;
      // Generic rebel/army drops: every monster type placed on the objective map can supply the item.
      for (const point of monsterPoints[hint] || [])
        add(hint, point.monsterId, objective.id, good?.name || objective.name);
    }
  }
  return [...rules.values()];
}

function skillDef(id, v) {
  const book = Number(v.learningBook) || 0;
  const bookGood = book ? goodsById.get(book) : null;
  const party = Number(bookGood?.party) || 0;
  const needLevel = Math.max(1, Number(bookGood?.limitGrade) || 1);
  const useWay = Number(v.useWay) || 1;
  const target = Number(v.target) || 0;
  const mode = useWay === 2 ? 2 : target === 6 ? 1 : [3, 4, 8].includes(target) ? 3 : 0;
  const scope = useWay === 2 ? 0 : target === 6 ? 1 : target === 1 ? 0 : 2;
  return {
    id,
    name: v.name || '',
    desc: v.desc || '',
    icon: Number(v.icoSmall) || 0,
    party,
    needLevel,
    mode,
    range: Number(v.rangeTiles) || 0,
    maxTargets: 1,
    e0: Number(v.effect0) || 0,
    e1: Number(v.effect1) || 0,
    e2: Number(v.effect2) || 0,
    sound: Number(v.soundSkillId) || 0,
    tab: Number(v.wugongType) || 1,
    showOrder: Number(v.showOrder) || 0,
    scope,
    book,
    bookIcon: Number(bookGood?.icon) || 0,
    iconBig: Number(v.icoBig) || Number(v.icoSmall) || 0,
    skillType: Number(v.skillType) || 2,
    depParam: Number(v.depletionParam) || 0,
    depValue: Number(v.depletionValue) || 0,
    bangGong: Number(v.bangGong) || 0,
    cdOwn: Math.max(0, Math.trunc((Number(v.cooldownMs) || 0) / 3.48)),
    flags: 0,
  };
}

function goodsDef(id, g) {
  const position = Number(g.po);
  const model = Number(g.avatarId);
  return {
    id,
    name: g.name || '',
    desc: g.desc || '',
    kind: Number(g.kind) || 1,
    icon: Number(g.icon) || 0,
    iconBig: Number(g.iconBig) || Number(g.icon) || 0,
    stack: Number(g.maxStack) || 99,
    limitGrade: Number(g.limitGrade) || 0,
    party: Number(g.party) || 0,
    position: position > 0 && position < 32 ? position : 0,
    model: model > 0 && model < 1000000 ? model : 0,
    durability: Math.max(0, Number(g.durability) || 0),
    attack: 0,
    defence: 0,
    crit: 0,
    dodge: 0,
    hp: 0,
    mp: 0,
    sp: 0,
    attackSpeed: 0,
    moveSpeed: 0,
    buyPrice: Math.max(0, Number(g.buyPrice) || 0),
    salePrice: Math.max(0, Number(g.salePrice) || 0),
    coolingTime: Math.max(0, Number(g.cooldownMs) || 0),
    publicType: Number(g.publicType) || 0,
    publicTime: Number(g.publicMs) || 0,
    drugType: 0,
    drugValue: 0,
    shopType: Number(g.kind) === 2 ? 99 : 4,
  };
}

// ---- tasks ----
// VCM is authoritative for every id it contains; local-only tasks are kept.
const taskById = new Map(localTasks.map((t) => [t.id, t]));
for (const t of taskTable) taskById.set(Number(t.id), convertTask(t));
const tasks = [...taskById.values()].sort((a, b) => a.id - b.id);
const dropRules = dropRulesFor(tasks);
write('server/data/tasks.json', tasks);
write('resolved-data/quest-drops.json', dropRules);

// ---- skills ----
const localSkillIds = new Set(localSkills.map((s) => s.id));
const extraSkills = Object.entries(skillTable)
  .map(([id, v]) => skillDef(Number(id), v))
  .filter((s) => !localSkillIds.has(s.id))
  .sort((a, b) => a.id - b.id);
const skills = [...localSkills, ...extraSkills];
write('server/data/skills.json', skills);

// ---- goods ----
const vcmGoods = Object.entries(goodsTable)
  .map(([id, g]) => goodsDef(Number(id), g))
  .sort((a, b) => a.id - b.id);
write('resolved-data/vcm-goods.json', vcmGoods);

// ---- npcs ----
const vcmNpcIds = new Set(npcTable.map((n) => Number(n.id)));
for (const [sceneId, entry] of sceneFiles) {
  const npcs = entry.data.npcs || [];
  const present = new Set(npcs.map((n) => Number(n.id)));
  let changed = false;
  for (const npc of npcTable.filter((n) => Number(n.sceneid) === sceneId)) {
    const id = Number(npc.id);
    const shop = String(npc.function_shop || '');
    const existing = npcs.find((n) => Number(n.id) === id);
    if (existing) {
      if (shop && existing.shop !== shop) { existing.shop = shop; changed = true; }
      continue;
    }
    if (present.has(id)) continue;
    npcs.push({
      id,
      name: npc.name,
      nickname: npc.nickname || '',
      sceneId,
      x: Number(npc.x) || 0,
      y: Number(npc.y) || 0,
      model: Number(npc.npcmodel) || 0,
      type: Number(npc.npctype) || 2,
      direction: Number(npc.direction) || 0,
      talk: npc.simpleTalk || '',
      icon: Number(npc.npc_icon) || 0,
      ...(shop ? { shop } : {}),
    });
    changed = true;
  }
  if (changed) {
    npcs.sort((a, b) => a.id - b.id);
    write('resolved-data/scene/' + entry.file, entry.data);
  }
}

const missingScenes = [...new Set(vcmNpcIds)].filter((id) => !npcById.get(id));
console.log('tasks', tasks.length, '(vcm', taskTable.length, '+ local-only', tasks.length - taskTable.length + ')');
console.log('skills', skills.length, '(local', localSkills.length, '+ vcm', extraSkills.length + ')');
console.log('goods', vcmGoods.length, 'drop rules', dropRules.length);
console.log('npc table', npcTable.length, 'missing scenes', missingScenes.length);
require('./build-client-item-ids.cjs');
