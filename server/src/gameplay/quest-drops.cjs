// Quest items that monsters drop while the matching kind-3 objective is open.
// Generated from the captured play.volamcm.com task table by
// server/scripts/import-vcm-tables.cjs (historical 4120 rule is included there).
const generated = require('../../../resolved-data/quest-drops.json');
const legacy = [
  { sceneId: 20001, cfgId: 1030, item: 20036, name: 'Lộc Bì' },
  { sceneId: 20013, cfgId: 1700, item: 20213, name: 'Bảo Lam Quán' },
  { sceneId: 20018, cfgId: 1800, item: 20025, name: 'Hàn Ngọc Sàng' },
  // Task 6600: Hoắc Đô drops Giải Độc Đơn
  { sceneId: 20003, cfgId: 1090, item: 20009, name: 'Giải Độc Đơn' },
  // Task 8900: Kiếm Đồng Tử drops Quân Tử Kiếm
  { sceneId: 20005, cfgId: 1280, item: 20012, name: 'Quân Tử Kiếm' },
  // Task 9400: Dược Đồng Tử drops Tuyệt Tình Đơn
  { sceneId: 20005, cfgId: 1300, item: 20013, name: 'Tuyệt Tình Đơn' },
  // Task 14821: Thủ Lĩnh Thích Khách drops Bắc Đẩu Thanh Phong Kiếm
  { sceneId: 20012, cfgId: 1646, item: 21014, name: 'Bắc Đẩu Thanh Phong Kiếm' },
  // Task 15500: Cơ Quan Khán Thủ drops Mũ Phượng
  { sceneId: 20014, cfgId: 1770, item: 20023, name: 'Mũ Phượng' },
  // Task 15600: Thạch Đầu Khán Thủ drops Hà Phí
  { sceneId: 20014, cfgId: 1780, item: 20024, name: 'Hà Phí' },
  // Task 16204: Ong Chúa drops Sữa Ong Chúa
  { sceneId: 20014, cfgId: 1781, item: 20268, name: 'Sữa Ong Chúa' },
  // Task 16288: Hình Nhân drops Võ Mục Di Thư
  { sceneId: 20014, cfgId: 1791, item: 20279, name: 'Võ Mục Di Thư' },
  // Task 17917: Đội Trưởng Trinh Sát drops Trinh Sát Lệnh
  { sceneId: 20010, cfgId: 1564, item: 20261, name: 'Trinh Sát Lệnh' },
  // Task 17920: Thủ Lĩnh Thương Binh drops Thủ Lĩnh Thương Yêu Bài
  { sceneId: 20011, cfgId: 1565, item: 20262, name: 'Thủ Lĩnh Thương Yêu Bài' },
  // Task 17921: Thủ Lĩnh Kỵ Binh drops Thủ Lĩnh Kỵ Yêu Bài
  { sceneId: 20011, cfgId: 1566, item: 20263, name: 'Thủ Lĩnh Kỵ Yêu Bài' },
  // Task 17922: Thủ Lĩnh Đao Binh drops Thủ Lĩnh Đao Yêu Bài
  { sceneId: 20011, cfgId: 1567, item: 20264, name: 'Thủ Lĩnh Đao Yêu Bài' }
];
const seen = new Set();
const rules = [...legacy, ...generated].filter((r) => {
  const key = `${r.sceneId}:${r.cfgId}:${r.item}`;
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
});

function dropFor(role, monster, taskDefs) {
  const active = role.tasks?.active;
  if (!active) return [];
  const out = [];
  for (const rule of rules) {
    if (rule.cfgId !== (monster.cfgId || 0)) continue;
    if (rule.sceneId !== (monster.scene ?? role.scene)) continue;
    let need = 0;
    for (const tid of Object.keys(active)) {
      const def = (taskDefs || []).find((d) => d.id === Number(tid));
      if (!def) continue;
      for (const v of def.objectives || [])
        if (v.kind === 3 && v.id === rule.item && (!v.sceneId || v.sceneId === rule.sceneId))
          need = Math.max(need, v.need || 0);
    }
    if (!need) continue;
    const have = (role.inventory?.slots || [])
      .filter((it) => it.slot >= 100 && it.id === rule.item)
      .reduce((n, it) => n + it.count, 0);
    if (have < need) out.push(rule);
  }
  return out;
}

module.exports = { rules, dropFor };
