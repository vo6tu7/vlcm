const { test } = require('node:test');
const assert = require('node:assert/strict');
const { dropFor } = require('../src/gameplay/quest-drops.cjs');
const tasks = require('../data/tasks.json');

const quest = tasks.find((d) => d.id === 4120);
const deer = { cfgId: 1030, scene: 20001 };

function role(bag) {
  return {
    scene: 20001,
    tasks: { active: { 4120: { counts: [] } } },
    inventory: { slots: bag.map((count, i) => ({ slot: 100 + i, id: 20036, count })) },
  };
}

test('Hươu drops Lộc Bì while quest 4120 still needs hides', () => {
  assert.equal(dropFor(role([]), deer, tasks).length, 1);
  assert.equal(dropFor(role([5]), deer, tasks).length, 1);
  assert.equal(dropFor(role([6]), deer, tasks).length, 0);
  assert.equal(dropFor(role([99]), deer, tasks).length, 0);
});

test('no drop without the quest, on another monster or scene', () => {
  const noQuest = role([]);
  delete noQuest.tasks;
  assert.equal(dropFor(noQuest, deer, tasks).length, 0);
  assert.equal(dropFor(role([]), { cfgId: 1020, scene: 20001 }, tasks).length, 0);
  assert.equal(dropFor(role([]), { cfgId: 1030, scene: 20002 }, tasks).length, 0);
  assert.equal(quest.objectives[0].id, 20036);
});
