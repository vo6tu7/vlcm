const tasks = require('../../data/tasks.json');
const models = require('../../../resolved-data/volamcm/monster-models.json');
const observed = Object.values(require('../../../resolved-data/original-monsters.json').scenes).flat();
const catalog = require('../../../resolved-data/original-monster-spots.json').spots;

function levelOf(t, obj) {
  const known = observed.find(r => r.cfgId === obj.id) || catalog.find(r => r.monsterID === obj.id);
  if (known) return known.level;
  return t.level || 1;
}

function packs(sceneId, grid, existing) {
  if (sceneId === 20002 || sceneId === 20028) return [];
  const result = [];
  for (const t of tasks) {
    for (const obj of (t.objectives || [])) {
      if (obj.kind !== 1 || obj.sceneId !== sceneId) continue;
      if (existing.some(r => r.cfgId === obj.id) || result.some(r => r.cfgId === obj.id)) continue;
      const model = models[obj.id];
      if (!model || !model.avatarId || model.hp <= 0) continue;
      let center;
      for (let r = 0; r <= 8 && !center; r++) {
        for (let y = obj.y - r; y <= obj.y + r && !center; y++) {
          for (let x = obj.x - r; x <= obj.x + r; x++) {
            if (!grid.solid(x, y)) {
              center = { x, y };
              break;
            }
          }
        }
      }
      if (!center) continue;
      const count = model.type === 2 ? 1 : Math.max(1, Math.min(3, obj.need || 1));
      const queue = [center], seen = new Set([`${center.x}:${center.y}`]);
      let added = 0;
      for (let i = 0; i < queue.length && added < count; i++) {
        const p = queue[i];
        if (![...existing, ...result].some(r => r.x === p.x && r.y === p.y)) {
          result.push({
            cfgId: obj.id,
            name: model.name || obj.name,
            model: model.avatarId,
            type: model.type || 0,
            maxHp: model.hp,
            level: levelOf(t, obj),
            ...p,
            direction: 0,
            placement: 'quest-spawn',
            modelSource: 'play.volamcm.com',
            anchorX: obj.x,
            anchorY: obj.y
          });
          added++;
        }
        for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
          const nx = p.x + dx, ny = p.y + dy, key = `${nx}:${ny}`;
          if (!seen.has(key) && Math.max(Math.abs(nx - center.x), Math.abs(ny - center.y)) <= 6 && grid.canStep(p.x, p.y, nx, ny)) {
            seen.add(key);
            queue.push({ x: nx, y: ny });
          }
        }
      }
    }
  }
  return result;
}

module.exports = { packs };
