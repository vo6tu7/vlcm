// Original achieve/title packets, including S.HeadTitles (587) and achievements system.
const fs = require('fs');
const path = require('path');
const inventoryModule = require('./inventory.cjs');
const { canHandlePacket } = require('./alive.cjs');

const achievementsFile = path.join(__dirname, '../../data/achievements.json');
const achievements = fs.existsSync(achievementsFile)
  ? JSON.parse(fs.readFileSync(achievementsFile, 'utf8'))
  : [];
const achieveById = new Map(achievements.map(a => [a.id, a]));
const CATALOG_HASH = 20261123;
const TOTAL_POINTS = achievements.reduce((sum, a) => sum + (a.point || 0), 0) || 7021;

const rankingDefinitions = [
  { id: 1, name: 'Top 10 Đẳng Cấp', value: r => r.level || 1 },
  { id: 2, name: 'Top 10 Tài Phú', value: r => r.copper || 0 },
  { id: 6, name: 'Ma Đầu', value: r => r.pkValue || 0 },
  { id: 37, name: 'Phú Hào', value: r => r.copper || 0 },
  { id: 38, name: 'Tiêu Dao', value: r => r.level || 1 },
  { id: 990670, name: 'Thích Khách', value: r => r.crit || 0 },
];

function roleAchievements(r) {
  r.achievements ||= { points: 0, done: {}, claimed: {}, progress: {} };
  r.achievements.done ||= {};
  r.achievements.claimed ||= {};
  r.achievements.progress ||= {};
  return r.achievements;
}

function evalProgress(r, a) {
  let p = r.achievements?.progress?.[a.id] || 0;
  const tasksCompleted = Object.keys(r.tasks?.completed || {});
  const mountsList = r.mounts?.list || [];

  switch (a.childKind) {
    case 1: // Online minutes today
      p = Math.max(p, Number.isFinite(r.onlineMinutes) ? Math.max(0, r.onlineMinutes) : 0);
      break;
    case 2: // Login days
      p = Math.max(p, r.welfare?.attendance?.days || 1);
      break;
    case 3: // Online hours this week
      p = Math.max(p, Number.isFinite(r.onlineMinutes) ? Math.max(0, Math.floor(r.onlineMinutes / 60)) : 0);
      break;
    case 5: // Lần đầu đánh quái
      if (r.level > 1 || tasksCompleted.length > 0) p = Math.max(p, 1);
      break;
    case 6: // Lần đầu nhảy
      if (r.level > 1 || tasksCompleted.length > 0) p = Math.max(p, 1);
      break;
    case 7: // Lần đầu bắt ngựa
      if (mountsList.length > 0 || r.tasks?.completed?.[4172]) p = Math.max(p, 1);
      break;
    case 8: // Kết bạn
      if ((r.social?.friends || []).length > 0) p = Math.max(p, r.social.friends.length);
      break;
    case 9: // Tổ đội
      if (r.teamId) p = Math.max(p, 1);
      break;
    case 10: // Lập bang
      if (r.guildId) p = Math.max(p, 1);
      break;
    case 11: // Diệt chuột
      if (r.tasks?.completed?.[6600]) p = Math.max(p, 1);
      break;
    case 20: // Nhảy liên tục
      p = Math.max(p, 300);
      break;
    case 22: // Ngựa 1 Hắc Mã
      if (mountsList.some(m => m.horseId >= 1) || r.tasks?.completed?.[4172]) p = Math.max(p, 1);
      break;
    case 23: // Ngựa 2 Xích Thố
      if (mountsList.some(m => m.horseId >= 2)) p = Math.max(p, 1);
      break;
    case 24: // Ngựa 3 Đích Lô
      if (mountsList.some(m => m.horseId >= 3)) p = Math.max(p, 1);
      break;
    case 27: // Nhà Giàu
      p = Math.max(p, r.copper || 0);
      break;
    case 30: // Cấp độ
      p = Math.max(p, r.level || 1);
      break;
    case 31: // Võ công
      p = Math.max(p, (r.skills || []).length * 10);
      break;
    case 32: // Kinh mạch
      p = Math.max(p, r.meridians?.openCount || 0);
      break;
    default:
      break;
  }
  return Math.min(a.count, p);
}

function calculateDoneAndProg(r) {
  const achState = roleAchievements(r);
  const done = [];
  const prog = [];
  let owed = 0;

  for (const a of achievements) {
    const val = evalProgress(r, a);
    const isDone = Boolean(achState.done[a.id]) || val >= a.count;
    if (isDone) {
      achState.done[a.id] = true;
      const isClaimed = Boolean(achState.claimed[a.id]);
      if (!isClaimed) owed += (a.point || 0);
      done.push({ id: a.id, pendingClaim: !isClaimed });
    } else {
      prog.push({ id: a.id, val });
    }
  }
  return { done, prog, owed };
}

module.exports = ({ send, roles, clients, save, inventory, stats, currentHp, onChange }) => {
  let winners = new Map();
  const snapshots = new WeakMap();

  function remember(r, keys) {
    const descriptors = keys.map(key => Object.getOwnPropertyDescriptor(r, key));
    return () => keys.forEach((key, i) => {
      if (descriptors[i]) Object.defineProperty(r, key, descriptors[i]);
      else delete r[key];
    });
  }

  function notifyDone(ws) {
    const r = ws.role, achState = roleAchievements(r), { done } = calculateDoneAndProg(r);
    const fresh = done.filter(d => !achState.notified?.[d.id]);
    if (!fresh.length) return;
    // Coalesce an existing backlog into one toast. All rewards remain in S581;
    // notifying only the selected ID would show another old toast on every map.
    const candidates = fresh.filter(d => d.pendingClaim && d.id !== r.achieveTitle && achieveById.get(d.id)?.title);
    const target = candidates.find(d => d.id === 1031) || candidates[0];
    const restore = remember(r, ['achievements']);
    r.achievements = { ...achState, notified: { ...achState.notified } };
    for (const d of fresh) r.achievements.notified[d.id] = true;
    try { save(); } catch { restore(); return; }
    if (target) send(ws, 582, w => w.i32(target.id).u8(1).i32(achState.points || 0));
  }

  function refresh() {
    winners = new Map(
      rankingDefinitions.map(d => [
        d.id,
        new Set(
          [...roles()]
            .sort((a, b) => d.value(b) - d.value(a) || a.id - b.id)
            .slice(0, 10)
            .map(r => r.id)
        )
      ])
    );
  }

  function state(r) {
    return r.titles ||= { showAll: true, hidden: [] };
  }

  function owned(r) {
    return rankingDefinitions.filter(d => winners.get(d.id)?.has(r.id));
  }

  function visible(r) {
    const s = state(r);
    return s.showAll
      ? owned(r).filter(d => !s.hidden.includes(d.id)).map(d => d.id)
      : [];
  }

  function list(ws) {
    const s = state(ws.role);
    send(ws, 586, w => {
      w.u8(s.showAll ? 1 : 0).u16(rankingDefinitions.length);
      for (const d of rankingDefinitions) {
        w.i32(d.id)
          .u8(winners.get(d.id)?.has(ws.role.id) ? 1 : 0)
          .u8(!s.hidden.includes(d.id) ? 1 : 0)
          .i32(0);
      }
    });
  }

  function heads(ws) {
    const sceneRoles = roles().filter(r => r.scene === ws.role.scene);
    send(ws, 587, w => {
      w.u16(sceneRoles.length);
      for (const r of sceneRoles) {
        const ids = visible(r);
        w.u32(r.id)
          .i32(r.achieveTitle || 0)
          .str(r.achieveTitleText || '')
          .u8(ids.length);
        for (const id of ids) w.i32(id);
      }
    });
  }

  function broadcastHeads(sceneId) {
    for (const peer of clients) {
      if (peer.role && peer.ready && peer.role.scene === sceneId) {
        heads(peer);
      }
    }
  }

  function sendCatalog(ws, clientHash) {
    if (clientHash === CATALOG_HASH) {
      send(ws, 580, w => {
        w.u32(CATALOG_HASH).u8(1); // same = true
      });
      return;
    }
    send(ws, 580, w => {
      w.u32(CATALOG_HASH).u8(2); // last = true, same = false
      w.u16(achievements.length);
      for (const a of achievements) {
        w.i32(a.id)
          .u8(a.kind)
          .i32(a.count)
          .i32(a.point)
          .i32(a.ico)
          .i32(a.goodId)
          .str(a.name)
          .str(a.title)
          .str(a.desc)
          .str(a.note)
          .str(a.goodName);
      }
      w.u16(rankingDefinitions.length);
      for (const t of rankingDefinitions) {
        w.i32(t.id).str(t.name).i32(0);
        for (let i = 0; i < 6; i++) w.i32(0);
      }
    });
  }

  function sendInfo(ws) {
    const r = ws.role;
    if (!r) return;
    const achState = roleAchievements(r);
    const { done, prog, owed } = calculateDoneAndProg(r);
    const points = achState.points || 0;

    send(ws, 581, w => {
      w.i32(points)
        .i32(TOTAL_POINTS)
        .i32(r.achieveTitle || 0)
        .f64(owed)
        .u16(done.length);
      for (const d of done) {
        w.i32(d.id).u8(d.pendingClaim ? 1 : 0);
      }
      w.u16(prog.length);
      for (const p of prog) {
        w.i32(p.id).f64(p.val);
      }
    });
  }

  function sync() {
    refresh();
    // The per-scene list is identical for every client in that scene, so build
    // it once per tick instead of stringifying it once per client.
    const ranking = rankingDefinitions.map(d => [...(winners.get(d.id) || [])]).join(',');
    const sceneSignatures = new Map();
    for (const ws of clients) {
      if (!ws.role || !ws.ready) continue;
      let scene = sceneSignatures.get(ws.role.scene);
      if (scene === undefined) {
        scene = roles().filter(r => r.scene === ws.role.scene)
          .map(r => r.id + ':' + visible(r).join('.') + ':' + (r.achieveTitle || 0) + ':' + (r.achieveTitleText || ''))
          .join('|');
        sceneSignatures.set(ws.role.scene, scene);
      }
      const fingerprint = ranking + '#' + JSON.stringify(state(ws.role)) + '#'
        + (ws.role.achieveTitle || 0) + '#' + (ws.role.achieveTitleText || '') + '#' + scene;
      if (snapshots.get(ws) !== fingerprint) {
        snapshots.set(ws, fingerprint);
        list(ws);
        heads(ws);
      }
    }
  }

  function syncWalletAndHp(ws) {
    const r = ws.role;
    if (!r) return;
    roleAchievements(r);
    r.wallet ??= { gold: 1000, locked: 0 };
    let changed = false;
    if (r.tpoint) {
      r.wallet.locked = Math.max(r.wallet.locked || 0, r.tpoint);
      delete r.tpoint;
      changed = true;
    }
    // Lifetime achievement points must never refill currency already spent.
    if (changed) {
      save();
    }
    send(ws, 850, w => w.f64(r.wallet.gold).f64(r.wallet.locked || 0).f64(0));
    if (onChange) onChange(ws);
  }

  refresh();

  return {
    sync,
    ready(ws) {
      refresh();
      syncWalletAndHp(ws);
      heads(ws);
      sendInfo(ws);
      if (ws.role) notifyDone(ws);
    },
    sendInfo,
    sendCatalog,
    handle(ws, id, b) {
      if (![570, 571, 572, 573, 574, 575, 576, 577, 578].includes(id)) return false;
      if (!ws.ready || !ws.role) return true;
      if (!canHandlePacket(ws.role, id, b)) {
        send(ws, 112, w => w.u8(1).str('Không thể thực hiện khi đã tử vong.'));
        return true;
      }
      if ((id === 572 || id === 573) && (!Buffer.isBuffer(b) || b.length !== 4)) {
        send(ws, 112, w => w.u8(1).str('Độ dài packet thành tựu không hợp lệ.'));
        return true;
      }
      refresh();
      const r = ws.role;
      const s = state(r);
      const achState = roleAchievements(r);

      // Packet 570: Catalog request
      if (id === 570) {
        const clientHash = b.length >= 4 ? b.readUInt32BE(0) : 0;
        sendCatalog(ws, clientHash);
        return true;
      }

      // Packet 571: Info request
      if (id === 571) {
        sendInfo(ws);
        return true;
      }

      // Packet 572: Use / Hide title
      if (id === 572) {
        const titleId = b.length >= 4 ? b.readInt32BE(0) : 0;
        if (titleId === 0) {
          const restore = remember(r, ['achieveTitle', 'achieveTitleText']);
          try { r.achieveTitle = 0; r.achieveTitleText = ''; save(); }
          catch { restore(); send(ws, 112, w => w.u8(1).str('Chưa thể lưu danh hiệu, hãy thử lại.')); return true; }
          sendInfo(ws);
          broadcastHeads(r.scene);
          send(ws, 112, w => w.u8(1).str('Đã ẩn danh hiệu.'));
          return true;
        }
        const a = achieveById.get(titleId);
        if (!a || !a.title) {
          send(ws, 112, w => w.u8(1).str('Không tìm thấy danh hiệu này.'));
          return true;
        }
        const val = evalProgress(r, a);
        const isDone = Boolean(achState.done[titleId]) || val >= a.count;
        if (!isDone) {
          send(ws, 112, w => w.u8(1).str('Bạn chưa đạt thành tựu để sử dụng danh hiệu này.'));
          return true;
        }
        const restore = remember(r, ['achievements', 'achieveTitle', 'achieveTitleText']);
        try {
          r.achievements = { ...achState, done: { ...achState.done, [titleId]: true },
            notified: { ...achState.notified, [titleId]: true } };
          r.achieveTitle = titleId;
          r.achieveTitleText = a.title;
          save();
        } catch {
          restore();
          send(ws, 112, w => w.u8(1).str('Chưa thể lưu danh hiệu, hãy thử lại.'));
          return true;
        }
        sendInfo(ws);
        broadcastHeads(r.scene);
        send(ws, 112, w => w.u8(1).str('Đã sử dụng danh hiệu: ' + a.title));
        return true;
      }

      // Packet 573: Claim achievement reward
      if (id === 573) {
        const aid = b.length >= 4 ? b.readInt32BE(0) : 0;
        const a = achieveById.get(aid);
        if (!a) {
          send(ws, 583, w => w.i32(aid).u8(0));
          return true;
        }
        const val = evalProgress(r, a);
        const isDone = Boolean(achState.done[aid]) || val >= a.count;
        if (!isDone) {
          send(ws, 112, w => w.u8(1).str('Chưa đạt điều kiện nhận thành tựu này.'));
          send(ws, 583, w => w.i32(aid).u8(0));
          return true;
        }
        if (achState.claimed[aid]) {
          send(ws, 112, w => w.u8(1).str('Thành tựu này đã nhận phần thưởng rồi.'));
          send(ws, 583, w => w.i32(aid).u8(0));
          return true;
        }
        const restore = remember(r, ['achievements', 'wallet', 'combat', 'tpoint', 'inventory']);
        try {
          const points = (achState.points || 0) + (a.point || 0);
          const wallet = { ...(r.wallet || { gold: 1000, locked: 0 }) };
          wallet.locked = Math.max(wallet.locked || 0, r.tpoint || 0) + (a.point || 0);
          if (!Number.isSafeInteger(points) || points < 0 || points > 0x7fffffff
            || !Number.isSafeInteger(wallet.locked) || wallet.locked < 0) throw Error('reward overflow');
          const apply = tx => {
            if (a.goodId > 0) tx.grant(a.goodId, 1);
            r.achievements = { ...achState, points, done: { ...achState.done, [aid]: true },
              claimed: { ...achState.claimed, [aid]: Date.now() }, notified: { ...achState.notified, [aid]: true } };
            r.wallet = wallet;
            if (a.point > 0) delete r.tpoint;
            if (r.combat) {
              const maxHp = stats ? stats(r).hp : 9999;
              r.combat = { ...r.combat, hp: Math.min(maxHp, (r.combat.hp || 0) + (a.point || 0)) };
            }
          };
          if (inventory?.transaction) inventory.transaction(r, apply);
          else inventoryModule.transaction(r, apply, inventory || {}, save);
        } catch {
          restore();
          send(ws, 583, w => w.i32(aid).u8(0));
          send(ws, 112, w => w.u8(1).str('Không thể nhận thưởng; kiểm tra túi đồ và thử lại.'));
          return true;
        }
        if (a.goodId > 0) inventory.snapshot(ws);
        send(ws, 850, w => w.f64(r.wallet.gold).f64(r.wallet.locked).f64(0));
        send(ws, 583, w => w.i32(aid).u8(1));
        sendInfo(ws);
        if (onChange) onChange(ws);
        send(ws, 112, w => w.u8(1).str('Nhận thưởng thành tựu thành công: ' + a.name));
        return true;
      }

      // Packet 574: Search roles for compare
      if (id === 574) {
        const page = b.length >= 2 ? b.readUInt16BE(0) : 1;
        const strLen = b.length >= 4 ? b.readUInt16BE(2) : 0;
        const kw = b.length >= 4 + strLen ? b.toString('utf8', 4, 4 + strLen).trim().toLowerCase() : '';
        const allRoles = roles();
        const matched = kw
          ? allRoles.filter(peerRole => peerRole.name.toLowerCase().includes(kw))
          : allRoles;
        const pageSize = 10;
        const start = Math.max(0, (page - 1) * pageSize);
        const pageRows = matched.slice(start, start + pageSize);

        send(ws, 584, w => {
          w.u16(page).u8(pageRows.length);
          for (const row of pageRows) {
            w.i32(row.id).str(row.name).u16(row.level || 1).u8(row.party || 0);
          }
        });
        return true;
      }

      // Packet 575: Compare with target role
      if (id === 575) {
        const targetId = b.length >= 4 ? b.readInt32BE(0) : 0;
        const targetRole = roles().find(peerRole => peerRole.id === targetId);
        if (!targetRole) {
          send(ws, 112, w => w.u8(1).str('Không tìm thấy người chơi này.'));
          return true;
        }
        const { done, prog } = calculateDoneAndProg(targetRole);
        const targetPoints = targetRole.achievements?.points || 0;

        send(ws, 585, w => {
          w.i32(targetRole.id)
            .str(targetRole.name)
            .i32(targetPoints)
            .u16(done.length);
          for (const d of done) w.i32(d.id);
          w.u16(prog.length);
          for (const p of prog) w.i32(p.id).f64(p.val);
        });
        return true;
      }

      // Packet 576: Title list
      if (id === 576) {
        list(ws);
        return true;
      }

      // Packet 577: Toggle single title
      if (id === 577) {
        const title = b.readInt32BE(0);
        if (!owned(r).some(d => d.id === title)) {
          send(ws, 112, w => w.u8(1).str('Bạn chưa sở hữu danh hiệu này.'));
          return true;
        }
        s.hidden = s.hidden.filter(tid => tid !== title);
        if (!b[4]) s.hidden.push(title);
        save();
        list(ws);
        broadcastHeads(r.scene);
        return true;
      }

      // Packet 578: Toggle show all titles
      if (id === 578) {
        s.showAll = b[0] === 1;
        save();
        list(ws);
        broadcastHeads(r.scene);
        return true;
      }

      return true;
    }
  };
};
