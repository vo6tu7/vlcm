// Combat Power ("Lực chiến" / "Xem lực chiến hiện tại")
// Handles client request Packet 1980 (0x7bc / ms.Info)
// and responds with Packet 1990 (0x7c6 / mt.Info)
// Decoded from chunk-FWJWP3DG.js (function Z).

module.exports = function createPowerSystem({ send, roles = () => [] }) {
  const appearance = require('./appearance.cjs');

  function calculatePower(r) {
    if (!r) return { total: 100 };
    const pact_LvNum = (r.level || 1) * 25;
    const pact_SpouseNum = r.spouse ? 100 : 0;
    const pt = r.points || [0, 0, 0, 0];
    const pact_PointNum = ((pt[0] || 0) + (pt[1] || 0) + (pt[2] || 0) + (pt[3] || 0)) * 5;
    const skillActNum = Object.values(r.known || {}).reduce((s, k) => s + (k.level || 1) * 20, 0);

    const nact_RouShen = 0;
    const nact_DanTian = 0;
    const nact_JingMai = (r.meridians || []).reduce((s, m) => s + (m.level || 0) * 35, 0);
    const nact_AnQi = 0;
    const nact_GongJian = 0;
    const nact_DongXiao = 0;
    const nact_CangJingGe = 0;

    let equip_LvNum = 0, equip_StarNum = 0, equip_ShuXingNum = 0, equip_EquipColorNum = 0, equip_StongNum = 0;
    const equipped = (r.inventory?.slots || []).filter(it => it.slot < 100 && it.count > 0);
    for (const eq of equipped) {
      equip_LvNum += (eq.level || 1) * 10;
      equip_StarNum += (eq.star || eq.enhance || 0) * 30;
      equip_ShuXingNum += (eq.attrs?.length || 0) * 20;
      equip_EquipColorNum += (eq.color || 1) * 25;
      equip_StongNum += (eq.gems?.length || 0) * 25;
    }
    const equip_HuShenFuNum = 0;
    const equip_ZhanWenNum = 0;
    const equip_YuPei = 0;

    const mount = r.mounts || {};
    const mount_LvNum = (mount.level || 0) * 40;
    const mount_PinJiNum = (mount.rank || 0) * 50;
    const mount_WuXingNum = 0;
    const mount_JieDuanNum = (mount.tier || 0) * 45;
    const mount_SkillNum = (mount.skills?.length || 0) * 60;
    const mount_MengHuanDuNum = 0;
    const mount_PointNum = 0;

    const nact_XiangLongShiBaZhang = 0;
    const nact_DuGuJiuJian = 0;
    const nact_YiJinJing = 0;

    const total = pact_LvNum + pact_SpouseNum + pact_PointNum + skillActNum +
      nact_RouShen + nact_DanTian + nact_JingMai + nact_AnQi + nact_GongJian + nact_DongXiao + nact_CangJingGe +
      equip_LvNum + equip_StarNum + equip_ShuXingNum + equip_HuShenFuNum + equip_EquipColorNum + equip_StongNum + equip_ZhanWenNum + equip_YuPei +
      mount_LvNum + mount_PinJiNum + mount_WuXingNum + mount_JieDuanNum + mount_SkillNum + mount_MengHuanDuNum + mount_PointNum +
      nact_XiangLongShiBaZhang + nact_DuGuJiuJian + nact_YiJinJing;

    return {
      total: Math.max(total, 120),
      pact_LvNum, pact_SpouseNum, pact_PointNum, skillActNum,
      nact_RouShen, nact_DanTian, nact_JingMai, nact_AnQi, nact_GongJian, nact_DongXiao, nact_CangJingGe,
      equip_LvNum, equip_StarNum, equip_ShuXingNum, equip_HuShenFuNum, equip_EquipColorNum, equip_StongNum, equip_ZhanWenNum, equip_YuPei,
      mount_LvNum, mount_PinJiNum, mount_WuXingNum, mount_JieDuanNum, mount_SkillNum, mount_MengHuanDuNum, mount_PointNum,
      nact_XiangLongShiBaZhang, nact_DuGuJiuJian, nact_YiJinJing
    };
  }

  function sendPowerInfo(ws, targetRole, kind = 0) {
    if (!targetRole) return;
    const p = calculatePower(targetRole);
    send(ws, 1990, w => {
      w.u8(kind);
      w.i32(targetRole.id);
      w.u8(targetRole.head || 1);
      w.str(targetRole.name || 'Hiệp Khách');
      w.u16(targetRole.level || 1);
      w.u8(targetRole.faction || targetRole.party || 0);
      w.str(typeof targetRole.spouse === 'string' ? targetRole.spouse : targetRole.spouse?.name || '');
      w.f64(p.total);
      w.u16(1); // rank
      w.i32(p.pact_LvNum);
      w.i32(p.pact_SpouseNum);
      w.f64(p.pact_PointNum);
      w.i32(p.skillActNum);
      w.i32(p.nact_RouShen);
      w.i32(p.nact_DanTian);
      w.i32(p.nact_JingMai);
      w.i32(p.nact_AnQi);
      w.i32(p.nact_GongJian);
      w.i32(p.nact_DongXiao);
      w.i32(p.nact_CangJingGe);
      w.i32(p.equip_LvNum);
      w.i32(p.equip_StarNum);
      w.i32(p.equip_ShuXingNum);
      w.i32(p.equip_HuShenFuNum);
      w.i32(p.equip_EquipColorNum);
      w.f64(p.equip_StongNum);
      w.i32(p.equip_ZhanWenNum);
      w.i32(p.equip_YuPei);
      w.i32(p.mount_LvNum);
      w.i32(p.mount_PinJiNum);
      w.i32(p.mount_WuXingNum);
      w.i32(p.mount_JieDuanNum);
      w.i32(p.mount_SkillNum);
      w.i32(p.mount_MengHuanDuNum);
      w.i32(p.mount_PointNum);
      w.i32(p.nact_XiangLongShiBaZhang);
      w.i32(p.nact_DuGuJiuJian);
      w.i32(p.nact_YiJinJing);
      w.u8(0); // shenbingArr.length
      w.i32(targetRole.body || 0);
      if (targetRole.mounts && !Array.isArray(targetRole.mounts.list)) {
        targetRole.mounts.list = [];
      }
      const look = appearance.entries(targetRole);
      w.u8(look.length);
      for (const l of look) w.u8(l.kind).i32(l.avatar);
      w.u8(0); // sets.length
      w.u8(0); // slots.length
      w.str(targetRole.guild || '');
    });
  }

  function handle(ws, id, b) {
    if (id === 1980) {
      const targetId = b && b.length >= 4 ? b.readInt32BE(0) : (ws.role ? ws.role.id : 0);
      const kind = b && b.length >= 5 ? b.readUInt8(4) : 0;
      const targetRole = (ws.role && targetId === ws.role.id) ? ws.role : (roles().find(r => r.id === targetId) || ws.role);
      sendPowerInfo(ws, targetRole, kind);
      return true;
    }
    return false;
  }

  return {
    handle,
    calculatePower,
    sendPowerInfo
  };
};
