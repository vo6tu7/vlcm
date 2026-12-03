const test = require('node:test');
const assert = require('node:assert/strict');
const questDrops = require('../src/gameplay/quest-drops.cjs');
const tasks = require('../data/tasks.json');

test('Quest drop rules for Hoắc Đô and all multi-objective targets', async (t) => {
  await t.test('Task 6600: Killing Hoắc Đô (1090) in scene 20003 drops Giải Độc Đơn (20009)', () => {
    const fakeRole = {
      scene: 20003,
      tasks: { active: { '6600': { counts: [1, 0] } } },
      inventory: { slots: [] }
    };
    const monster = { cfgId: 1090, scene: 20003 };
    const drops = questDrops.dropFor(fakeRole, monster, tasks);
    assert.equal(drops.length, 1);
    assert.equal(drops[0].item, 20009);
    assert.equal(drops[0].name, 'Giải Độc Đơn');
  });

  await t.test('All 12 quest monsters have valid drop rules for their collection items', () => {
    const cases = [
      { taskId: 6600, scene: 20003, cfgId: 1090, item: 20009 },
      { taskId: 8900, scene: 20005, cfgId: 1280, item: 20012 },
      { taskId: 9400, scene: 20005, cfgId: 1300, item: 20013 },
      { taskId: 14821, scene: 20012, cfgId: 1646, item: 21014 },
      { taskId: 15500, scene: 20014, cfgId: 1770, item: 20023 },
      { taskId: 15600, scene: 20014, cfgId: 1780, item: 20024 },
      { taskId: 16204, scene: 20014, cfgId: 1781, item: 20268 },
      { taskId: 16288, scene: 20014, cfgId: 1791, item: 20279 },
      { taskId: 17917, scene: 20010, cfgId: 1564, item: 20261 },
      { taskId: 17920, scene: 20011, cfgId: 1565, item: 20262 },
      { taskId: 17921, scene: 20011, cfgId: 1566, item: 20263 },
      { taskId: 17922, scene: 20011, cfgId: 1567, item: 20264 }
    ];

    for (const c of cases) {
      const fakeRole = {
        scene: c.scene,
        tasks: { active: { [String(c.taskId)]: { counts: [1, 0] } } },
        inventory: { slots: [] }
      };
      const drops = questDrops.dropFor(fakeRole, { cfgId: c.cfgId, scene: c.scene }, tasks);
      assert.ok(drops.length >= 1, `Monster ${c.cfgId} must drop quest item ${c.item} for task ${c.taskId}`);
      assert.equal(drops[0].item, c.item);
    }
  });
});
