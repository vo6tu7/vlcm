const { selectTargets } = require('../combat/targets.cjs');
const { isAlive, canHandlePacket } = require('./alive.cjs');
const timing = require('../combat/timing.cjs');
const { support, attackSkill, learned } = require("./skill-rules.cjs");
const definitions = require("../../data/skills.json");
// Packet 210 uses a u16 frame length; only send skills the player can actually own.
const catalogDefinitions = definitions.filter(
  (d) =>
    d.book > 0 ||
    (d.id >= 50000 && d.id <= 50007) ||
    (d.id >= 53000 && d.id <= 53099) ||
    (d.id >= 58000 && d.id <= 58099) ||
    (d.id >= 6001 && d.id <= 6004) ||
    (d.id >= 88001 && d.id <= 88003) ||
    d.id === 90001
);
const { requiredExp, reward } = require("./progression.cjs");
const itemBuffRules = require("./item-buffs.cjs");
const DUMMY_MAX_HP = 2_000_000_000;
const { passiveStats, drainAmount } = require("../combat/skill-stats.cjs");
const byId = new Map(definitions.map((d) => [d.id, d]));
module.exports = function gameplay({ send, clients, save, persist, world, collision, roles = () => [...clients].map(p => p.role).filter(Boolean), scenes = new Map(), transfer, trainingDummy = !scenes.size }) {
  const dummies = new Map();
  const combo = require("./pve-combo.cjs").createCombo({
    send, changed: ws => {
      if (ws.entity) for (const peer of world.observers(ws.entity))
        send(peer, 116, w => { w.u32(ws.role.id); require('./appearance.cjs').write(w, ws.role); });
    }
  });
  const { Effects, acupoint } = require("../combat/effects.cjs");
  const effects = new Effects({
    send, world, onPulse: (entity, e, elapsed) => {
      if (itemBuffRules.recover(entity.peer, e, elapsed, { stats, mana })) { sheet(entity.peer); self(entity.peer); jump.state(entity.peer); send(entity.peer, 212, w => w.i32(entity.peer.role.combat.mp ?? stats(entity.peer.role).mp).i32(stats(entity.peer.role).mp)); save(); return; }
      const actor = entity.actor;
      if (!actor || actor.hp <= 0) return;
      const exact = (e.fractionalDamage || 0) + (actor.maxHp || DUMMY_MAX_HP) * e.perSecond * elapsed / 1000;
      const damage = Math.min(actor.hp, Math.floor(exact)); e.fractionalDamage = exact - Math.floor(exact);
      actor.hp -= damage;
      for (const peer of world.observers(entity)) send(peer, 110, w => w.u32(entity.id).i32(actor.hp).i32(actor.maxHp || DUMMY_MAX_HP));
      if (actor.hp === 0) killed(actor, e.sourceId || 0);
      save();
    }, onChange: entity => {
      if (entity.peer) { const ws = entity.peer; ws.role.combat.hp = Math.min(currentHp(ws.role), stats(ws.role).hp); mana(ws); jump.pp(ws); sheet(ws); self(ws); send(ws, 614, w => w.u16(movementSpeed(ws))); jump.state(ws); save(); }
    }
  });
  const { SkillRuntime } = require("../combat/skill-runtime.cjs");
  const runtime = new SkillRuntime({
    effects, definitions: byId, knock: (caster, target, distance) => {
      const dx = Math.sign(target.x - caster.x), dy = Math.sign(target.y - caster.y);
      const x = target.x + dx * distance, y = target.y + dy * distance;
      if ((!dx && !dy) || !collision?.canStep(target.scene, target.x, target.y, x, y)) return false;
      world.move(target, x, y);
      if (target.actor) { target.actor.x = x; target.actor.y = y; }
      if (target.peer) { target.peer.role.x = x; target.peer.role.y = y; save(); }
      for (const peer of world.observers(target)) send(peer, 217, w => w.u32(target.id).i16(x).i16(y).u8(0));
      return true;
    }
  });
  const jump = new (require("../movement/jump.cjs").Jump)({ send, world, collision, stats, effects, save, speed: movementSpeed });
  const status = (r, id) => (r.combat?.effects?.[id]?.until || 0) > Date.now();
  function movementSpeed(ws) { const api = require('./mounts.cjs'); return Math.floor((150 + api.bonuses(ws.role)[8]) * (status(ws.role, 53021) ? .7 : 1)); }
  const monsterHurt = (ws, d) => {
    if (!isAlive(ws.role) || jump.flying(ws)) return;
    const isBoss = d.type === 2;
    const baseDmg = 12 + (d.level || 1) * 3;
    const damage = Math.max(1, Math.floor((baseDmg * (isBoss ? 2 : 1)) - stats(ws.role).def * .2));
    const hp = Math.max(0, currentHp(ws.role) - damage);
    ws.role.combat.hp = hp; ws.role.combat.inCombatUntil = Date.now() + 10000;
    if (ws.role.meditating) meditation.stop(ws);
    for (const peer of world.observers(ws.entity)) {
      send(peer, 109, w => w.u32(d.id).u32(ws.role.id).i32(hp).i32(damage).u8(0).i32(50000));
      send(peer, 110, w => w.u32(ws.role.id).i32(hp).i32(stats(ws.role).hp));
    }
    if (hp === 0) death(ws, d.id);
    self(ws); resources(ws); save();
  };
  function death(ws, killerId = 0) {
    const r = ws.role;
    if (!ws.ready || !r || isAlive(r)) return false;
    r.combat.hp = 0;
    if (!r.combat.awaitingRevive) {
      r.combat.awaitingRevive = true;
      r.combat.reviveAt = Date.now() + 30000;
    }
    auto.stop(ws); meditation.stop(ws); trade.cancel(ws);
    if (r.mounts?.rideId) mounts.handle(ws, 352, Buffer.alloc(0));
    const peers = new Set([ws, ...(ws.entity ? world.observers(ws.entity) : [])]);
    // The dialog closes on the next client frame unless EntityDead arrives first.
    for (const peer of peers) send(peer, 111, w => w.u32(r.id).u32(killerId).i16(r.x).i16(r.y));
    instance.death(ws);
    save();
    return true;
  }
  const monsterAI = require('./monster-ai.cjs')({
    world, collision, effects, send,
    alive: ws => isAlive(ws.role),
    hurt: monsterHurt,
  });
  const questDrops = require('./quest-drops.cjs');
  function dropQuestItems(ws, d) {
    const r = ws.role;
    for (const rule of questDrops.dropFor(r, { cfgId: d.cfgId, scene: d.entity?.scene ?? r.scene }, tasks.definitions)) {
      if (!inventory.grant(r, rule.item, 1)) { notice(ws, 'Túi đồ đã đầy, không thể nhận vật phẩm nhiệm vụ.'); continue; }
      inventory.snapshot(ws); tasks.refresh(ws); save();
      notice(ws, 'Nhận được ' + rule.name + ' x1.');
    }
  }
  function killed(d, killer) {
    if (d.respawning) return; d.respawning = true; effects.clear(d.entity);
    broadcast(d, 111, w => w.u32(d.id).u32(killer));
    const ws = [...clients].find(peer => peer.ready && peer.role?.id === killer && peer.role.scene === d.entity.scene);
    const award = () => {
      if (ws) tasks.event(ws, 1, d.questKillTarget || d.cfgId || d.id, d.entity.scene);
      if (d.exp && ws) {
        combo.kill(ws, d.id);
        dropQuestItems(ws, d);
        mounts.gain(ws, require("../../data/mount-rules.json").killExp);
        const spouseBonus = marriage.isSpousePresent(ws.role) ? 1.3 : 1;
        const gainedExp = Math.floor(d.exp * itemBuffRules.expMultiplier(ws.role) * spouseBonus);
        const levels = reward(ws.role, gainedExp, d.copper);
        if (levels && isAlive(ws.role)) { ws.role.combat.hp = stats(ws.role).hp; ws.role.combat.mp = stats(ws.role).mp; state(ws); }
        sheet(ws); self(ws);
        notice(ws, `Hạ ${d.name}: +${gainedExp} EXP, +${d.copper} đồng.${levels ? ` Đạt cấp ${ws.role.level}, +${levels * 5} điểm tiềm năng!` : ""}`);
        if (d.type === 2) {
          const bossMsg = `[Thế Giới] Chúc mừng hiệp sĩ ${ws.role.name} đã anh dũng tiêu diệt Boss ${d.name}!`;
          for (const peer of clients) {
            if (peer.ready) {
              send(peer, 108, (w) => w.u8(1).u32(0).str("Hệ Thống").str(bossMsg));
              notice(peer, bossMsg);
            }
          }
        }
        save();
      }
    };
    if (!ws || !trade.defer(ws, award)) award();
    const timer = setTimeout(() => {
      // The client removes monster corpses after 3 seconds. S115 only revives
      // an entity still in its cache, so respawn needs a full AOI leave/enter.
      world.remove(d.entity);
      d.hp = d.maxHp || DUMMY_MAX_HP; d.respawning = false; d.ai = null;
      d.x = d.spawnX; d.y = d.spawnY; d.entity.x = d.x; d.entity.y = d.y;
      world.add(d.entity);
    }, 5000); timer.unref();
  }
  const auto = require("./auto.cjs").createAuto({
    send,
    save,
    definitions,
    targets: (ws) => {
      return [...(dummies.get(ws.role.scene)?.values() || [])].filter(d =>
        !d.respawning && (!ws.entity?.visible || ws.entity.visible.has(d.entity)));
    },
    cast: (ws, id, b) => { const ok = handle(ws, id, b); const skill = ws.role.autoConfig?.mountSkill; if (id === 200 && skill > 0) { const packet = Buffer.alloc(4); packet.writeInt32BE(skill); mounts.handle(ws, 2080, packet); } return ok; },
    mana,
    needsHealing: (ws) => currentHp(ws.role) < stats(ws.role).hp,
    supply,
  });
  const guild = require("./guild.cjs")({ send, clients, roles, save, changed: ws => { self(ws); inventory.snapshot(ws); } });
  const social = require("./social.cjs")({ send, clients, roles, save, scenes, stats });
  const itemBuffs = itemBuffRules.create({ effects, stats, mana, save });
  const inventory = require("./inventory.cjs")({
    send,
    save,
    stats,
    mana,
    self,
    sheet,
    useMount: (ws, item) => mounts.use(ws, item),
    useBuff: (ws, item, def, desc, count, notice) => require('../movement/jump-appearance.cjs').use(ws, item, count, { notify: notice, save, changed: syncJumpAppearance }) || itemBuffs.use(ws, item, def, desc, count, notice),
    transfer,
    resources,
    onLearn: ws => { state(ws); self(ws); sheet(ws); },
  });
  const meridian = require("./meridian.cjs")({
    send,
    save,
    onChange: (ws) => {
      sheet(ws);
      self(ws);
      inventory.snapshot(ws);
      if (ws.entity) for (const peer of world.observers(ws.entity)) send(peer, 116, w => { w.u32(ws.role.id); require("./appearance.cjs").write(w, ws.role) });
    },
  });
  const biguan = require("./biguan.cjs")({
    send,
    save,
    inventory,
    reward,
    self,
    sheet,
    resources,
    notice,
    stats,
    clients,
    world
  });
  const activity = require("./activity.cjs")({
    send,
    notice,
  });
  const mounts = require("./mounts.cjs")({
    send, save, world, speed: movementSpeed,
    inventory, combat: require("./mount-combat.cjs")({
      send, world, stats,
      targets: ws => dummies.get(ws.role.scene)?.values() || [],
      canAct: ws => ws.ready && !jump.flying(ws) && !effects.blocked(ws.entity) && isAlive(ws.role),
      heal: (ws, id, n) => { if (!isAlive(ws.role)) return; if (id === 55001) { if (!inventory.grant(ws.role, 900025, 1)) { notice(ws, 'Túi đầy, không thể nhận sữa ngựa.'); return; } inventory.snapshot(ws); } else if (id === 55006) ws.role.combat.mp = Math.min(stats(ws.role).mp, mana(ws) + n); else if (id === 55007) ws.role.combat.pp = Math.min(stats(ws.role).pp, jump.pp(ws) + n); else ws.role.combat.hp = Math.min(stats(ws.role).hp, currentHp(ws.role) + n); resources(ws); self(ws); save(); },
      hurt: (ws, d, id, n) => { monsterAI.engage(d, ws); n = Math.min(combo.damage(ws, d, n), d.hp); d.hp -= n; broadcast(d, 109, w => w.u32(ws.role.id).u32(d.id).i32(d.hp).i32(n).u8(0).i32(id)); broadcast(d, 110, w => w.u32(d.id).i32(d.hp).i32(d.maxHp)); if (d.hp === 0) killed(d, ws.role.id); save(); }
    }),
    wildDefinitions: (() => { const fs = require('fs'), p = require('path').join(__dirname, '../../data/wild-mounts.json'), local = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p)) : []; const grid = collision?.maps?.get(20030); const horses = require('./monsters.cjs').allSpawns(20030, grid).filter(row => require('./wild-horses.cjs').horseId(20030, row.cfgId)).map(row => ({ entityId: row.id, scene: 20030, cfgId: row.cfgId, horseId: require('./wild-horses.cjs').horseId(20030, row.cfgId), model: row.model, x: row.x, y: row.y })); return [...local, ...horses]; })(),
    canRide: ws => !jump.flying(ws) && !effects.blocked(ws.entity) && isAlive(ws.role),
    onChange: ws => { sheet(ws); self(ws); resources(ws); jump.state(ws); send(ws, 614, w => w.u16(movementSpeed(ws))); if (ws.entity) for (const peer of world.observers(ws.entity)) { send(peer, 116, w => { w.u32(ws.role.id); require("./appearance.cjs").write(w, ws.role) }); } }
  });
  const meditation = require("./meditation.cjs")({
    send, world, auto, notice, mounts,
    allowed: ws => isAlive(ws.role) && !jump.flying(ws) && !effects.blocked(ws.entity)
      && !((collision?.maps?.get(ws.role.scene)?.cells[ws.role.y * collision.maps.get(ws.role.scene).w + ws.role.x] || 0) & 8)
      && (ws.role.combat?.inCombatUntil || 0) <= Date.now(),
    activity, reward, sheet, self, resources, save,
  });
  const tasks = require("./tasks.cjs")({ send, save, scenes, reward, inventory, onChange: ws => { sheet(ws); self(ws); }, onAccept: (ws, d) => { if (d.id === 12100 && dummies.has(20028)) dummy(ws, 20028); } });
  const mail = require("./mail.cjs")({ send, clients, roles, save, inventory });
  const trade = require("./trade.cjs")({
    send, clients, save, persist, inventory,
    settle: ws => { inventory.snapshot(ws); self(ws); sheet(ws); },
  });
  const autoTick = auto.tick;
  auto.tick = ws => { if (!trade.isLocked(ws)) return autoTick(ws); };
  const instance = require("./instance.cjs")({
    send, clients, save, transfer, reward, inventory, notice, scenes,
    team: ws => social.team(ws), revive: ws => revive(ws, false), onRevive: revived,
  });
  const marriage = require("./marriage.cjs")({ send, clients, save, roles, notice, inventory, stats, scenes,
    settle: ws => { state(ws); self(ws); sheet(ws); },
  });
  const welfare = require("./welfare.cjs")({ send, save, roles, clients, inventory, notice });
  const gift = require("./gift.cjs")({ send, save, inventory, notice, roles });
  const power = require("./power.cjs")({ send, roles });
  const voice = require("./voice.cjs")({
    send,
    clients,
    roles,
    scenes,
    getTeamPeers: (ws) => {
      const t = social.team?.(ws);
      if (!t) return [ws];
      return [...clients].filter(p => p.ready && p.role && t.members.includes(p.role.id));
    },
    getGuildPeers: (ws) => {
      const g = guild.own?.(ws.role);
      if (!g) return [ws];
      return [...clients].filter(p => p.ready && p.role && g.members.some(m => m.id === p.role.id));
    }
  });
  function syncJumpAppearance(ws) {
    const flags = require('../movement/jump-appearance.cjs').flags(ws.role);
    ws.lastJumpAppearance = flags; jump.state(ws);
    if (ws.entity) for (const peer of world.observers(ws.entity)) send(peer, 116, w => { w.u32(ws.role.id); require('./appearance.cjs').write(w, ws.role); });
  }
  function init(r) {
    tasks.init(r);
    mounts.init(r);
    inventory.init(r);
    meridian.init(r);
    mail.init(r);
    instance.init(r);
    welfare.init(r);
    r.claimedGifts ||= {};
    r.redeemedCodes ||= {};
    r.points ||= [0, 0, 0, 0];
    r.free ??= 10;
    r.copper ??= 10000;
    r.known ||= {};
    r.combat ||= { cooldowns: {}, castUntil: 0 };
    r.combat.buffs ||= {};
    const starter = definitions.find(
      (d) => d.party === r.party && d.needLevel === 1 && d.mode === 1,
    );
    r.known[50000] ||= { level: 1, slot: 2 };
    if (starter) r.known[starter.id] ||= { level: 1, slot: 1 };
  }
  function stats(r) {
    init(r);
    const gear = inventory.bonuses(r);
    if (status(r, 52005)) gear.atk -= gear.weaponAtk || 0;
    if (status(r, 52004)) gear.def -= gear.armorDef || 0;
    const pet = mounts.bonuses(r);
    gear.hp += pet[0]; gear.atk += pet[3]; gear.def += pet[4];
    const passive = passiveStats(r);
    passive.mp += pet[1]; passive.pp += pet[2]; passive.crit += pet[5]; passive.dodge += pet[6];
    const meridianAdd = status(r, 58004) ? Array(7).fill(0) : meridian.add(r);
    const active = (id) => (r.combat.buffs[id]?.until || 0) > Date.now();
    const achieveHp = r.achievements?.points || 0;
    return itemBuffRules.modify(r, {
      hp: Math.floor(
        (1000 + (r.level - 1) * 40 + gear.hp + r.points[3] * 8 + passive.hp + meridianAdd[4] + achieveHp) *
        (active(58002) ? 1.25 : 1),
      ),
      mp: 500 + (r.level - 1) * 10 + r.points[3] * 4 + passive.mp + meridianAdd[5],
      pp: 100 + r.points[3] + passive.pp + meridianAdd[6],
      atk: Math.floor(
        (50 + (r.level - 1) * 5 + gear.atk + r.points[0] * 2 + passive.atk + meridianAdd[0]) *
        (active(52008) ? 1 + Math.min(1, (r.known[52008]?.level || 0) * .01) : 1) *
        (active(58001) ? 1.5 : 1),
      ),
      def: Math.floor(
        (10 + (r.level - 1) * 2 + gear.def + r.points[1] * 2 + passive.def + meridianAdd[1]) *
        (active(52009) ? 1 + Math.min(1, (r.known[52009]?.level || 0) * .01) : 1) *
        (active(58001) ? 0.75 : 1),
      ),
      crit: Math.floor((r.points[2] + passive.crit + meridianAdd[2]) * (status(r, 53025) ? .8 : 1)),
      dodge: Math.floor((r.points[2] * 2 + passive.dodge + meridianAdd[3]) * (status(r, 53023) ? .8 : 1) * (active(58002) ? .75 : 1)),
    });
  }
  function resources(ws) {
    send(ws, 212, w => w.i32(mana(ws)).i32(stats(ws.role).mp));
    send(ws, 822, w => w.i32(jump.pp(ws)).i32(stats(ws.role).pp));
  }
  function supply(ws, c) {
    const r = ws.role, max = stats(r);
    if (!isAlive(r) || effects.blocked(ws.entity)) return;
    const plans = [['hp', 'isSupplyHP', 'hpCount', 'hpType', [[900001, 300], [2014, 30000]]],
    ['mp', 'isSupplyMP', 'mpCount', 'mpType', [[900002, 150], [2015, 30000]]],
    ['pp', 'isSupplySP', 'spCount', 'spType', [[2016, 1000]]]];
    for (const [key, flag, threshold, order, choices] of plans) {
      const current = key === 'hp' ? currentHp(r) : key === 'mp' ? mana(ws) : jump.pp(ws);
      if (!c[flag] || !c[threshold] || current * 100 >= max[key] * c[threshold]) continue;
      if (choices.some(([id]) => itemBuffRules.active(r, id))) continue;
      const ordered = [...choices].sort((a, b) => c[order] === 1 ? a[1] - b[1] : b[1] - a[1]);
      const item = ordered.map(([id]) => r.inventory.slots.find(it => it.id === id && it.slot >= 100 && it.count > 0)).find(Boolean);
      if (!item) continue;
      const b = Buffer.alloc(10); b.writeInt32BE(item.id); b.writeInt16BE(item.slot, 4); b.writeInt32BE(1, 6);
      inventory.handle(ws, 260, b);
    }
  }
  function currentHp(r) {
    return Math.min(stats(r).hp, r.combat.hp ?? stats(r).hp);
  }
  function supportCast(ws, skill, target) {
    const r = ws.role,
      d = byId.get(skill),
      rule = support[skill],
      now = Date.now();
    if (!isAlive(r)) return;
    if (!learned(r, d) || (target !== r.id && target !== 0)) return;
    if (skill === 6003) {
      if (!r.spouse) { notice(ws, "Thủ Hộ cần phối ngẫu; chưa thể kích hoạt."); return; }
      r.combat.buffs[6003] = { until: now + 1800000 };
      notice(ws, "Đã kích hoạt Thủ Hộ: Bảo vệ phối ngẫu trong 30 phút.");
      save();
      return;
    }
    const cost = skill === 58001 ? 1000 : 10;
    const p = runtime.rule(skill)?.parameters || {};
    if (
      now < r.combat.castUntil ||
      now < (r.combat.cooldowns[skill] || 0)
    )
      return;
    if (mana(ws) < cost) { notice(ws, "Không đủ nội lực: kỹ năng cần " + cost + " NL."); return; }
    if (rule.kind === "heal" && currentHp(r) >= stats(r).hp) return;
    r.combat.mp -= cost;
    r.combat.castUntil = now + timing.actionDelay(r);
    const cd = timing.cooldown(r, d);
    r.combat.cooldowns[skill] = now + cd;
    if (rule.kind === "heal") {
      const healAmount = Math.max(1, Math.floor(stats(r).hp * Math.min(1, (r.known[skill]?.level || 0) * (p.max_hp_ratio_per_level || 0.01))));
      r.combat.hp = Math.min(stats(r).hp, currentHp(r) + healAmount);
      if (ws.entity) {
        for (const peer of world.observers(ws.entity)) {
          send(peer, 110, (w) => w.u32(r.id).i32(r.combat.hp).i32(stats(r).hp));
          if (skill === 52007 && peer !== ws && peer.ready && peer.role && (r.party && peer.role.party === r.party)) {
            const allyMax = stats(peer.role).hp;
            if (isAlive(peer.role) && currentHp(peer.role) < allyMax) {
              const allyHeal = Math.max(1, Math.floor(allyMax * Math.min(1, (r.known[skill]?.level || 0) * (p.max_hp_ratio_per_level || 0.01))));
              peer.role.combat.hp = Math.min(allyMax, currentHp(peer.role) + allyHeal);
              for (const p of world.observers(peer.entity))
                send(p, 110, (w) => w.u32(peer.role.id).i32(peer.role.combat.hp).i32(allyMax));
              self(peer);
            }
          }
        }
      }
    }
    else {
      if (skill === 58002) r.combat.hp = currentHp(r);
      const duration = p.duration_ms || Math.min(p.max_duration_ms || 120000, (p.duration_per_level_ms || 1000) * (r.known[skill]?.level || 1));
      r.combat.buffs[skill] = { until: now + duration };
      if (ws.entity)
        effects.apply(ws.entity, {
          id: skill,
          icon: d.icon,
          name: d.name,
          desc: d.desc,
          duration,
          status: 0,
        });
    }
    for (const peer of world.observers(ws.entity))
      send(peer, 214, (w) => w.u32(r.id).i32(skill).u8(1).u32(r.id).u16(0));
    send(ws, 213, (w) => w.u8(1).i32(skill).u32(cd).u32(cd));
    send(ws, 212, (w) => w.i32(r.combat.mp).i32(stats(r).mp));
    send(ws, 112, (w) => w.u8(0).str("Đã dùng " + d.name));
    sheet(ws);
    self(ws);
    save();
  }
  function mana(ws) {
    const max = stats(ws.role).mp,
      now = Date.now();
    const combat = ws.role.combat;
    combat.mp ??= max;
    combat.mpAt ??= now;
    const elapsed = Math.max(0, Math.floor((now - combat.mpAt) / 1000));
    combat.mp = Math.min(max, combat.mp + elapsed * 5);
    combat.mpAt += elapsed * 1000;
    return combat.mp;
  }
  function sheet(ws) {
    const r = ws.role,
      s = stats(r);
    send(ws, 380, (w) => {
      w.u16(r.level)
        .f64(r.exp || 0)
        .f64(requiredExp(r.level))
        .i32(currentHp(r))
        .i32(s.hp)
        .i32(s.mp)
        .i32(s.pp)
        .i32(s.atk)
        .i32(s.def)
        .i32(s.crit)
        .i32(s.dodge)
        .u16(timing.attackSpeed(r))
        .u16(movementSpeed(ws))
        .i32(r.free);
      for (const p of r.points) w.i32(p);
      w.f64(r.copper);
    });
    info(ws);
  }
  function info(ws) {
    let r = ws.role,
      s = stats(r);
    send(ws, 1210, (w) =>
      w
        .u8(r.party)
        .u8(r.head)
        .str("")
        .str("")
        .i32(0)
        .i32(r.zhenqi.now)
        .i32(r.zhenqi.max)
        .i32(mana(ws))
        .i32(s.mp)
        .i32(jump.pp(ws))
        .i32(s.pp)
        .i32(0)
        .u8(0),
    );
  }
  function self(ws) {
    let r = ws.role,
      s = stats(r);
    send(ws, 113, (w) =>
      w
        .u16(r.level)
        .f64(r.exp || 0)
        .f64(requiredExp(r.level))
        .i32(currentHp(r))
        .i32(s.hp)
        .i32(s.atk)
        .i32(s.def)
        .f64(r.copper),
    );
  }
  function catalog(ws) {
    send(ws, 210, (w) => {
      w.u16(catalogDefinitions.length);
      for (const d of catalogDefinitions)
        w.i32(d.id)
          .str(d.name)
          .str(d.desc)
          .i32(d.icon)
          .u8(d.party)
          .u16(d.needLevel)
          .u8(d.mode)
          .u8(d.range)
          .u8(d.maxTargets)
          .i32(d.e0)
          .i32(d.e1)
          .i32(d.e2)
          .i32(d.sound)
          .u8(d.tab)
          .u8(d.showOrder)
          .u8(d.scope);
    });
    send(ws, 1400, (w) => {
      w.u16(catalogDefinitions.length);
      for (const d of catalogDefinitions)
        w.i32(d.id)
          .i32(d.book || 0)
          .i32(d.bookIcon || 0)
          .i32(d.iconBig || d.icon)
          .u8(d.skillType || 2)
          .u8(d.depParam || 0)
          .u16(d.depValue || 0)
          .u16(d.bangGong || 0)
          .u32(d.cdOwn || 0)
          .u8(d.flags || 0);
    });
    state(ws);
  }
  function upgradeQi(k) {
    return 20 + 2 * k.level;
  }
  function state(ws) {
    const r = ws.role,
      s = stats(r),
      known = Object.entries(r.known);
    send(ws, 211, (w) => {
      w.u8(r.party).u8(0).i32(mana(ws)).i32(s.mp).u8(known.length);
      for (const [id, k] of known)
        w.i32(+id)
          .u16(k.level)
          .u8(k.slot)
          .u16(+id === 50000 ? 0 : (runtime.rule(+id)?.parameters.mp_cost || 10))
          .u32(timing.cooldown(r, byId.get(+id) || { id: +id }))
          .u32(Math.max(0, (ws.role.combat.cooldowns?.[id] || 0) - Date.now()))
          .u32(timing.cooldown(r, byId.get(+id) || { id: +id }));
    });
    send(ws, 1212, (w) => {
      w.f64(known.reduce((sum, [, k]) => sum + k.level, 0)).u8(known.length);
      for (const [id, k] of known)
        w.i32(+id)
          .u16(k.level)
          .u16(k.level + 1)
          .f64(100 * k.level)
          .i32(upgradeQi(k))
          .i32(k.train || 0)
          .u8(k.level >= r.level ? 1 : 0);
    });
    if (ws.entity) for (const peer of world.observers(ws.entity)) send(peer, 116, w => { w.u32(r.id); require('./appearance.cjs').write(w, r) });

  }
  function broadcast(d, id, fn) {
    if (!d) return;
    for (const ws of world.observers(d.entity)) send(ws, id, fn);
  }
  function dummy(ws, sceneId = ws.role.scene) {
    const r = ws.role;
    const initialized = dummies.has(sceneId), actors = dummies.get(sceneId) || new Map();
    dummies.set(sceneId, actors);
    function spawn(d) {
      d.spawnX = d.x; d.spawnY = d.y; d.hp = d.maxHp;
      d.entity = {
        id: d.id, actor: d, scene: sceneId, x: d.x, y: d.y,
        write: w => w.u32(d.id).u8(3).str(d.name).i32(d.cfgId || 0).i32(d.model || 143)
          .u8(0).u16(d.level ?? 1).i16(d.x).i16(d.y).u8(d.direction || 0)
          .i32(d.hp).i32(d.maxHp).u8(d.hp <= 0 ? 1 : 0).u8(0).u16(0)
      };
      actors.set(d.id, d); world.add(d.entity);
    }
    if (!initialized && sceneId === 20001 && trainingDummy) spawn({ id: 500001, x: 91, y: 94, name: "Mộc Nhân Luyện Công", maxHp: DUMMY_MAX_HP });
    if (sceneId === 20028 && r.tasks?.active?.[12100] && !actors.has(10000000 + 20028 * 1000 + 1)) {
      const model = require("../../../resolved-data/volamcm/monster-models.json")[1500];
      const level = 50, isBoss = model?.type === 2;
      // Match the existing local monster reward formula in monsters.cjs.
      if (model) spawn({ cfgId: 1500, questKillTarget: 1500, id: 10000000 + 20028 * 1000 + 1, name: model.name || "Ni Ma Tinh", model: model.avatarId, maxHp: model.hp, level, type: model.type, exp: (35 + level * 15) * (isBoss ? 5 : 1), copper: (10 + level * 5) * (isBoss ? 3 : 1), x: 57, y: 50, direction: 0, placement: "quest-spawn", modelSource: "play.volamcm.com" });
    }
    if (initialized) return;
    const scene = scenes.get(sceneId), grid = collision?.maps?.get(sceneId);
    if (!scene || !grid) return;
    for (const row of require("./monsters.cjs").spawns(sceneId, grid)) spawn(row);
  }

  function notice(ws, text) {
    send(ws, 112, (w) => w.u8(1).str(text));
  }
  function handle(ws, id, b) {
    const r = ws.role;
    if (!canHandlePacket(r, id, b)) { console.warn(`[death-state] rejected packet=${id} role=${r?.id ?? 'unknown'}`); notice(ws, 'Không thể thực hiện khi đã tử vong.'); return true; }
    if (trade.guard(ws, id, b)) {
      if (id === 657 && !isAlive(r)) instance.death(ws);
      return true;
    }
    if (id === 870) return trade.handle(ws, id, b);
    init(r);
    const isPassive = [10002, 10003, 40301, 1192, 7, 1191].includes(id);
    if (!isPassive) {
      if ([3, 10061, 10051, 819, 200, 6, 351].includes(id)) {
        meditation.recordAction(ws);
      } else {
        ws.lastActionTime = Date.now();
      }
    }
    if (guild.handle(ws, id, b)) return true;
    if (social.handle(ws, id, b)) return true;
    if (meditation.handle(ws, id, b)) return true;
    if (id === 819) { jump.handle(ws, b); return true; }
    if ((id === 200 || id === 6) && jump.flying(ws)) return true;
    if ((id === 200 || id === 6) && (effects.blocked(ws.entity) || (id === 200 && b.readInt32BE() !== 50000 && status(r, 52002)))) return true;
    if (tasks.handle(ws, id, b)) return true;
    if (mounts.handle(ws, id, b)) return true;
    if (meridian.handle(ws, id, b)) return true;
    if (biguan.handle(ws, id, b)) return true;
    if (activity.handle(ws, id, b)) return true;
    if (inventory.handle(ws, id, b)) return true;
    if (auto.handle(ws, id, b)) return true;
    if (mail.handle?.(ws, id, b)) return true;
    if (instance.handle?.(ws, id, b)) return true;
    if (marriage.handle?.(ws, id, b)) return true;
    if (welfare.handle(ws, id, b)) return true;
    if (gift.handle(ws, id, b)) return true;
    if (power.handle(ws, id, b)) return true;
    if (voice.handle(ws, id, b)) return true;
    if (id === 370) {
      sheet(ws);
      return true;
    }
    if (id === 371 || id === 372) {
      if (b.length !== 16) throw Error("points length");
      let pts = Array.from({ length: 4 }, (_, i) => b.readInt32BE(i * 4)),
        total = pts.reduce((a, b) => a + b, 0);
      let valid =
        pts.every((n, i) => n >= 0 && (id === 371 || n <= r.points[i])) &&
        (id === 372 || total <= r.free);
      if (valid) {
        r.points = r.points.map((n, i) => n + (id === 371 ? pts[i] : -pts[i]));
        r.free += id === 371 ? -total : total;
        save();
        sheet(ws);
        self(ws);
      }
      send(ws, 381, (w) =>
        w
          .u8(id === 371 ? 1 : 2)
          .u8(valid ? 0 : 1)
          .str(valid ? "Đã cập nhật tiềm năng" : "Điểm tiềm năng không hợp lệ"),
      );
      return true;
    }
    if (id === 1200) {
      if (b.length !== 1) throw Error("head length");
      if (b[0] >= 10 && b[0] <= 39) {
        r.head = b[0];
        save();
        send(ws, 1211, (w) => w.u8(r.head));
        info(ws);
      }
      return true;
    }
    if (id === 201) {
      if (b.length !== 5) throw Error("slot length");
      let skill = b.readInt32BE(),
        slot = b[4];
      if (r.known[skill] && slot <= 10) {
        for (const k of Object.values(r.known))
          if (slot && k.slot === slot) k.slot = 0;
        r.known[skill].slot = slot;
        save();
        state(ws);
      }
      return true;
    }
    if (id === 1201) {
      if (b.length !== 5) throw Error("upgrade length");
      let skill = b.readInt32BE(),
        k = r.known[skill];
      if (!k) return true;
      const copper = 100 * k.level,
        qiCost = Math.max(0, upgradeQi(k) - (k.train || 0));
      if (k.level >= r.level) notice(ws, "Cần tăng cấp nhân vật để nâng võ công.");
      else if (r.copper < copper) notice(ws, "Không đủ tiền đồng.");
      else if (r.zhenqi.now < qiCost) notice(ws, "Không đủ chân khí.");
      else {
        r.copper -= copper;
        r.zhenqi.now -= qiCost;
        k.level++;
        save();
        state(ws);
        self(ws);
        meridian.qi(ws);
      }
      return true;
    }
    if (id === 200 || id === 6) {
      if (!ws.ready) return true;
      if (b.length !== (id === 200 ? 8 : 4)) throw Error("cast length");
      let skill = id === 200 ? b.readInt32BE() : 50000,
        target = b.readUInt32BE(id === 200 ? 4 : 0),
        k = r.known[skill],
        d = dummies.get(r.scene)?.get(target) || (target === 0 ? [...(dummies.get(r.scene)?.values() || [])].filter(actor => actor.hp > 0).sort((a, b) => Math.hypot(a.x - r.x, a.y - r.y) - Math.hypot(b.x - r.x, b.y - r.y))[0] : undefined),
        def = byId.get(skill);
      if (d) ws.mountTarget = d.id;
      if (skill === 90001 && learned(r, def)) {
        const stance = r.training?.dichCanKinhStance;
        const duration = runtime.rule(90001).parameters.duration_by_training_stance_ms[stance];
        if (!duration) { notice(ws, "Chưa có dữ liệu thức Dịch Cân Kinh để xác minh thời gian miễn nhiễm."); return true; }
        if (Date.now() < r.combat.castUntil || Date.now() < (r.combat.cooldowns[skill] || 0) || mana(ws) < 10) return true;
        effects.remove(ws.entity, 52003); runtime.emit(r, ws.entity, 90001, { duration }); r.combat.mp -= 10; r.combat.cooldowns[skill] = Date.now() + timing.cooldown(r, def); r.combat.castUntil = Date.now() + timing.actionDelay(r); state(ws); save(); return true;
      }
      if (skill === 6004 && learned(r, def)) {
        if (!r.spouse) { notice(ws, "Hợp Bích cần có phối ngẫu."); return true; }
        const peer = [...clients].find(p => p.ready && p.role?.id === r.spouse.id && p.role.scene === r.scene);
        if (!peer) { notice(ws, "Phối ngẫu không ở cùng bản đồ để Hợp Bích."); return true; }
        const targetX = peer.role.x, targetY = peer.role.y;
        world.move(ws.entity, targetX, targetY);
        r.x = targetX; r.y = targetY;
        for (const p of world.observers(ws.entity)) send(p, 107, w => w.u32(r.id).i16(targetX).i16(targetY).u8(0));
        notice(ws, "Hợp Bích: Đã dịch chuyển tức thời đến bên phối ngẫu!");
        save();
        return true;
      }
      if (support[skill]) {
        supportCast(ws, skill, target);
        return true;
      }
      if (
        !learned(r, def) ||
        !attackSkill(def) ||
        !d ||
        (d.id !== target && !(def.mode === 0 && target === 0)) ||
        d.hp <= 0 || d.respawning ||
        (ws.entity?.visible && !ws.entity.visible.has(d.entity))
      ) {
        notice(ws, "Chọn quái còn sống để tấn công.");
        return true;
      }
      if (Math.max(Math.abs(r.x - d.x), Math.abs(r.y - d.y)) > def.range + 1) {
        notice(ws, "Mục tiêu ở quá xa.");
        return true;
      }
      const victims = selectTargets(r, d, def, dummies.get(r.scene)?.values() || []);
      if (!victims.length) { notice(ws, "Không có mục tiêu trong phạm vi chiêu."); return true }
      const now = Date.now();
      if (
        now < (ws.role.combat.castUntil || 0) ||
        now < (ws.role.combat.cooldowns?.[skill] || 0)
      )
        return true;
      const cost = skill === 50000 ? 0 : 10;
      if (mana(ws) < cost) {
        notice(ws, "Không đủ nội lực.");
        return true;
      }
      if (ws.role.mounts?.rideId) {
        mounts.handle(ws, 352, Buffer.alloc(0));
      }
      ws.role.combat.mp -= cost;
      ws.role.combat.cooldowns ||= {};
      const cooldown = timing.cooldown(r, def);
      ws.role.combat.cooldowns[skill] = now + cooldown;
      ws.role.combat.castUntil = now + timing.actionDelay(r);
      ws.role.combat.inCombatUntil = now + 10000;
      send(ws, 212, (w) => w.i32(ws.role.combat.mp).i32(stats(r).mp));
      info(ws);
      send(ws, 213, (w) => w.u8(1).i32(skill).u32(cooldown).u32(cooldown));
      const viewers = new Set([ws]);
      for (const victim of victims) for (const peer of world.observers(victim.entity)) viewers.add(peer);
      for (const peer of viewers) send(peer, 214, w => { w.u32(r.id).i32(skill).u8(victims.length); for (const victim of victims) w.u32(victim.id).u16(200) });
      for (const d of victims) {
        const utility = runtime.direct(r, d.entity, skill);
        if (utility && ![53019, 53021, 53023, 53025].includes(skill)) continue;
        let damage = Math.floor((stats(r).atk + k.level * 10) * runtime.beforeHit(r, d.entity, def));
        damage = combo.damage(ws, d, damage);
        monsterAI.engage(d, ws);
        const removedHp = Math.min(d.hp, damage);
        d.hp = Math.max(0, d.hp - damage);
        if (skill === 52001) {
          r.combat.hp = Math.min(
            stats(r).hp,
            currentHp(r) + drainAmount(r, d.entity.peer?.role, removedHp),
          );
          self(ws);
        }
        broadcast(d, 109, (w) =>
          w.u32(r.id).u32(d.id).i32(d.hp).i32(damage).u8(0).i32(skill),
        );
        broadcast(d, 110, (w) => w.u32(d.id).i32(d.hp).i32(d.maxHp));
        if (d.hp > 0) {
          const double = runtime.onHit(r, d.entity, def);
          if (double) { const extra = Math.min(d.hp, damage); d.hp -= extra; broadcast(d, 109, w => w.u32(r.id).u32(d.id).i32(d.hp).i32(extra).u8(0).i32(skill)); broadcast(d, 110, w => w.u32(d.id).i32(d.hp).i32(d.maxHp)); }
          const proc = acupoint({
            caster: r,
            target: d.entity,
            skill: def,
            definitions: byId,
          });
          if (proc && d.hp > 0) {
            effects.apply(d.entity, proc);
            broadcast(d, 216, (w) => w.u32(d.id).i32(53010));
          }
        }
        if (d.hp === 0) killed(d, r.id);
      }
      save();
      return true;
    }
    return false;
  }
  function revived(ws) {
    const r = ws.role, maxHp = stats(r).hp;
    const peers = new Set([ws, ...(ws.entity ? world.observers(ws.entity) : [])]);
    for (const peer of peers) {
      send(peer, 115, w => w.u32(r.id).i16(r.x).i16(r.y).i32(r.combat.hp));
      send(peer, 110, w => w.u32(r.id).i32(r.combat.hp).i32(maxHp));
    }
    self(ws); sheet(ws); resources(ws);
    notice(ws, 'Bạn đã hồi sinh.');
  }
  function revive(ws, publish = true) {
    const r = ws.role;
    if (!r || currentHp(r) > 0) return false;
    r.combat.hp = stats(r).hp;
    delete r.combat.reviveAt;
    delete r.combat.awaitingRevive;
    r.combat.inCombatUntil = 0;
    if (publish) { save(); revived(ws); send(ws, 681, w => w.u8(1)); }
    return true;
  }
  function tick(ws) {
    instance.tick(ws);
    if (ws.ready && ws.role) {
      tasks.refresh(ws);
      if (!trade.isLocked(ws)) { mounts.tick(ws); meditation.tick(ws); }
    }
    if (!ws.role || !ws.ready) return;
    // Keep recovery for legacy timer states; deaths shown in the dialog wait for C657.
    if (!ws.role.activeInstance && !ws.role.combat?.awaitingRevive && currentHp(ws.role) <= 0
      && (ws.role.combat?.reviveAt || 0) <= Date.now()) revive(ws);
    const actors = dummies.get(ws.role.scene);
    if (actors) monsterAI.tick(ws.role.scene, actors);
    social.tick(ws);
    combo.tick(ws);
    const langba = require('../movement/jump-appearance.cjs').flags(ws.role);
    if (ws.lastJumpAppearance !== langba) syncJumpAppearance(ws);
    const buffs = ws.role.combat?.buffs;
    if (!buffs) return;
    let expired = false;
    for (const [id, buff] of Object.entries(buffs))
      if (buff.until <= Date.now()) {
        delete buffs[id];
        expired = true;
      }
    if (expired) {
      sheet(ws);
      self(ws);
      save();
    }
  }
  return {
    combo,
    meditation,
    social,
    guild,
    init,
    sheet,
    self,
    catalog,
    dummy,
    handle,
    auto,
    tick,
    effects,
    stats,
    currentHp,
    inventory,
    mounts,
    tasks,
    meridian,
    biguan,
    activity,
    resources,
    revive,
    death,
    runtime, movementSpeed, jump,
    monsterAI, monsterHurt, killed, byId,
    mail, trade, instance, marriage, welfare, voice, gift, power,
  };
};
