// Wire layout follows the original client ItemStore (chunk-LTSCT4IL).
const MAX_PAGES = 10;
const { types: { isAsyncFunction } } = require('node:util');
let activeTransaction = null;
class TransactionAborted extends Error {
  constructor(reason) { super(`TransactionAborted: ${reason}`); this.code = 'TRANSACTION_ABORTED'; }
}

// Shared by the inventory API and legacy injected inventory adapters.
function transaction(role, fn, operations, save = () => {}) {
  if (activeTransaction) {
    const error = new TransactionAborted('nested transaction is not supported');
    activeTransaction.abort(error);
    throw error;
  }
  if (isAsyncFunction(fn)) throw new Error('transaction must be sync');
  const staged = { ...role, inventory: structuredClone(role.inventory) };
  if (role.wallet != null) staged.wallet = structuredClone(role.wallet);
  let open = true, failure = null;
  const abort = error => { failure ||= error; return failure; };
  function checkOpen() {
    if (!open) throw new Error('transaction is closed');
    if (failure) throw failure;
  }
  function invoke(name, args, mustSucceed = false) {
    checkOpen();
    let result;
    try { result = operations[name](staged, ...args); }
    catch (error) { throw abort(error); }
    if (mustSucceed && result === false) {
      throw abort(new TransactionAborted(`${name} failed (${args.join(', ')})`));
    }
    return result;
  }
  const tx = Object.freeze({
    grant: (...args) => invoke('grant', args, true),
    consume: (...args) => invoke('consume', args, true),
    hasItem: (...args) => invoke('hasItem', args),
    hasSpace: (...args) => invoke('hasSpace', args),
    bonuses: () => invoke('bonuses', []),
  });
  activeTransaction = { abort };
  try {
    const result = fn(tx);
    if (result != null && typeof result.then === 'function') {
      // Observe rejections from an invalid async callback without allowing commit.
      Promise.resolve(result).catch(() => {});
      throw new Error('transaction must be sync');
    }
    if (failure) throw failure;
    open = false;
    // Detach objects returned by tx.hasItem from the committed inventory too.
    const committed = structuredClone(staged.inventory);
    const inventoryBefore = Object.getOwnPropertyDescriptor(role, 'inventory');
    const walletBefore = Object.getOwnPropertyDescriptor(role, 'wallet');
    try {
      if (committed !== undefined) role.inventory = committed;
      if (role.wallet == null && staged.wallet != null) role.wallet = staged.wallet;
      save();
    } catch (error) {
      if (inventoryBefore) Object.defineProperty(role, 'inventory', inventoryBefore);
      else delete role.inventory;
      if (walletBefore) Object.defineProperty(role, 'wallet', walletBefore);
      else delete role.wallet;
      throw error;
    }
    return result;
  } finally {
    open = false;
    activeTransaction = null;
  }
}
const { canHandlePacket } = require('./alive.cjs');
const originalMall = require('../../../resolved-data/original-mall.json');
const gear = [
  {id:2001,name:'Kiếm Tân Thủ (local)',position:1,attack:20,icon:3138,buyPrice:1000},
  {id:2002,name:'Áo Tân Thủ (local)',position:3,defence:12,icon:3312,buyPrice:800},
  {id:2003,name:'Nhẫn Tân Thủ (local)',position:9,hp:150,icon:4000,buyPrice:600},
  {id:2011,name:'Kiếm Tinh Luyện (local)',position:1,attack:40,icon:3138,mallPrice:100},
  {id:2012,name:'Áo Tinh Luyện (local)',position:3,defence:25,icon:3312,mallPrice:80},
].map(d=>({...d,kind:2,stack:1,drugType:0,value:0,salePrice:100,shopType:d.position===1?1:3}));
const localDefs = [...gear,
 ...[[900021,21,'Yên Ngựa',2789],[900022,22,'Giáp Ngựa',2775],[900023,23,'Móng Ngựa',2765],[900024,24,'Dây Cương',2744]].map(([id,position,name,icon])=>({id,position,name,icon,kind:2,stack:1,attack:position===21?10:0,defence:position===22?10:0,hp:position===24?50:0,moveSpeed:position===23?5:0,drugType:0,value:0})),
  {id:900025,name:'Sữa Ngựa',icon:2469,kind:1,stack:99,drugType:16,value:300},
  {id:900020,name:'Cỏ Thú Cưỡi',icon:2470,kind:1,stack:99,buyPrice:100,shopType:6,drugType:0,value:100},
  ...require('../../data/meridian.json').items.map(item=>({...item,drugType:0,value:0})),
  { id: 900013, name: 'Bùa Mở Rương (local miễn phí)', icon: 4003, drugType: 0, value: 0 },
  { id: 900001, name: 'Kim Sang Dược (local)', icon: 2469, kind: 3, drugType: 16, value: 300, buyPrice: 100, salePrice: 20 },
  { id: 900002, name: 'Nội Lực Đan (local)', icon: 2468, kind: 3, drugType: 17, value: 150, buyPrice: 80, salePrice: 16 },
  { id: 3004, name: 'Chùy Lam', icon: 5019, iconBig: 5023, kind: 24, stack: 9999, buyPrice: 500, salePrice: 100, shopType: 4, drugType: 0, value: 0 },
  { id: 3005, name: 'Chùy lục', icon: 5018, iconBig: 5022, kind: 24, stack: 9999, buyPrice: 1000, salePrice: 200, shopType: 4, drugType: 0, value: 0 },
  { id: 3006, name: 'Chùy tím', icon: 5017, iconBig: 5021, kind: 24, stack: 9999, buyPrice: 2000, salePrice: 400, shopType: 4, drugType: 0, value: 0 },
];
const originalIds = new Set(originalMall.items.map(d=>d.id));
const bookSkills=new Map(require('../../data/skills.json').filter(d=>d.book>0).map(d=>[d.book,d]));
const mountItems=require('../../../resolved-data/mount-items.json');
const taskItems=require('../../../resolved-data/task-items.json').items;
const vcmGoodsRaw=require('../../../resolved-data/vcm-goods.json');
const mountEquipOverrides=new Map([
  [121101, { attack: 10, buyPrice: 1000 }],
  [122101, { hp: 50, buyPrice: 1000 }],
  [123101, { defence: 10, buyPrice: 1000 }],
  [124101, { moveSpeed: 5, buyPrice: 1000 }],
]);
const vcmGoods=vcmGoodsRaw.map(g => mountEquipOverrides.has(g.id) ? { ...g, ...mountEquipOverrides.get(g.id) } : g);
const vcmDescs=new Map(vcmGoods.filter(d=>d.desc).map(d=>[d.id,d.desc]));
const taskDescs=new Map(taskItems.filter(d=>d.desc).map(d=>[d.id,d.desc]));
const localDescs=new Map(Object.entries({
  900001:'Thuốc hồi phục sinh lực, dùng khi đang chiến đấu.',
  900002:'Đan dược hồi phục nội lực.',
  900013:'Bùa dùng để mở rộng rương chứa đồ.',
  900020:'Cỏ tươi dùng để thu phục thú cưỡi hoang dã.',
  900021:'Yên ngựa, trang bị thú cưỡi giúp tăng tấn công.',
  900022:'Giáp ngựa, trang bị thú cưỡi giúp tăng phòng ngự.',
  900023:'Móng ngựa, trang bị thú cưỡi giúp tăng tốc độ di chuyển.',
  900024:'Dây cương, trang bị thú cưỡi giúp tăng sinh lực.',
  900025:'Sữa ngựa, thức ăn hồi phục sinh lực cho thú cưỡi.',
  2001:'Vũ khí tân thủ, tấn công cơ bản.',
  2002:'Áo giáp tân thủ, phòng ngự cơ bản.',
  2003:'Nhẫn tân thủ, tăng sinh lực.',
  2011:'Vũ khí tinh luyện, tấn công cao hơn trang bị tân thủ.',
  2012:'Áo giáp tinh luyện, phòng ngự cao hơn trang bị tân thủ.',
  1010:'Đồng nhân dùng để khai thông kinh mạch.',
  1015:'Bùa dùng để bế quan tu luyện.',
  1213:'Long châu, vật phẩm quý dùng cho kinh mạch.',
  1215:'Đồng nhân chân long, dùng để khai thông kinh mạch cấp cao.',
  9101:'Búp bê chân khí chưa tích đầy.',
  9102:'Búp bê chân khí đã tích đầy.',
  9103:'Phách của cổ thụ, nguyên liệu tu luyện.',
  9115:'Phách của cổ thụ, nguyên liệu tu luyện cao cấp.',
  9736:'Chân khí chân long hộ thể.',
  30403:'Cao dược chữa trị vết thương, hồi phục sinh lực.',
  3004:'Nhấp đôi mở giao diện Luyện trang bị, tối đa có thể cường hóa đến cấp 11 và cộng thêm thuộc tính x5 hiện tại.',
  3005:'Nhấp đôi mở giao diện Luyện trang bị, tối đa có thể cường hóa đến cấp 11 và cộng thêm thuộc tính x5 hiện tại.',
  3006:'Nhấp đôi mở giao diện Luyện trang bị, tối đa có thể cường hóa đến cấp 11 và cộng thêm thuộc tính x5 hiện tại.'
}).map(([id,v])=>[Number(id),v]));
const localCatalogIds=new Set([...localDefs,...taskItems,...mountItems].map(d=>d.id));
const clientItemIds=new Set(require('../../../resolved-data/client-item-ids.json'));
const shopItemIds=new Set(Object.values(require('../../../resolved-data/shop-items.json')).flat());
const defs = [...localDefs.filter(d=>!originalIds.has(d.id)),...originalMall.items,...mountItems.filter(d=>!originalIds.has(d.id)&&!localDefs.some(v=>v.id===d.id)),...taskItems.filter(d=>!originalIds.has(d.id)&&!localDefs.some(v=>v.id===d.id)&&!mountItems.some(v=>v.id===d.id)),...vcmGoods.filter(d=>!originalIds.has(d.id)&&!localDefs.some(v=>v.id===d.id)&&!mountItems.some(v=>v.id===d.id)&&!taskItems.some(v=>v.id===d.id))];
const consumables = {
  30101: { type: 'hp', value: 300 },
  30102: { type: 'hp', value: 1000 },
  30103: { type: 'hp', value: 3000 },
  30104: { type: 'hp', value: 8000 },
  30403: { type: 'hp', value: 50000 },
  900001: { type: 'hp', value: 300 },
  30201: { type: 'mp', value: 200 },
  30202: { type: 'mp', value: 600 },
  30203: { type: 'mp', value: 1500 },
  30204: { type: 'mp', value: 4000 },
  900002: { type: 'mp', value: 150 },
  30301: { type: 'pp', value: 20 },
  30302: { type: 'pp', value: 40 },
  30303: { type: 'pp', value: 60 },
  30304: { type: 'pp', value: 100 },
  2010: { type: 'zhenqi', value: 1000 },
  2011: { type: 'zhenqi', value: 5000 },
  2012: { type: 'zhenqi', value: 20000 },
  2013: { type: 'zhenqi', value: 50000 },
};

const mallRows = originalMall.tabs.flatMap(t=>t.rows.map(row=>({...row,tab:t.tab})));
function fallbackDesc(d) {
  if ([-1].includes(d.id)) return 'Tiền đồng dùng để mua bán vật phẩm tại thương nhân và nâng cấp kỹ năng.';
  if ([-2].includes(d.id)) return 'Vàng không khóa, dùng để giao dịch và mua sắm trong Thương Thành.';
  if ([-3].includes(d.id)) return 'Vàng khóa, nhận được từ phúc lợi, dùng trong Thương Thành khóa.';
  if (d.kind === 2) {
    if (d.attack) return 'Trang bị vũ khí sắc bén, gia tăng uy lực tấn công.';
    if (d.defence) return 'Trang bị phòng cụ kiên cố, gia tăng khả năng phòng ngự.';
    return 'Trang bị quý báu, nâng cao các chỉ số sinh lực và thuộc tính.';
  }
  if (d.kind === 46) return 'Bí tịch võ học thần bí, lĩnh ngộ giúp gia tăng công lực võ công.';
  if (d.kind === 24) return 'Khoáng thạch và nguyên liệu quý, dùng để chế tác, rèn luyện trang bị.';
  if (d.kind === 1) return 'Dược phẩm trân quý, bồi bổ kinh mạch và hồi phục thể trạng tức thì.';
  return 'Vật phẩm giang hồ hữu dụng, hỗ trợ hiệp khách trên con đường bôn tẩu.';
}
function description(id) {
  const d = defs.find(x => x.id === id);
  return mallRows.find(row => row.itemId === id)?.desc ||
    taskDescs.get(id) ||
    vcmDescs.get(id) ||
    localDescs.get(id) ||
    (d ? fallbackDesc(d) : '');
}
module.exports = function inventory({ send, save, stats, mana, self, sheet, useBuff, useMount, transfer, resources, onLearn }) {
  const valid = (r, slot) => Number.isInteger(slot) && slot >= 100 && slot < 100 + r.inventory.pages * 30;
  function init(r) {
    if (r.inventory && !r.inventory.originalCatalogVersion) {
      for(const it of r.inventory.slots) if([1001,1002,1013].includes(it.id)) it.id=({1001:900001,1002:900002,1013:900013})[it.id];
      r.inventory.originalCatalogVersion=1;
    }
    r.wallet ??= {gold:1000,locked:0};
    r.inventory ??= { pages: 1, slots: [ { slot: 100, id: 900001, count: 20 }, { slot: 101, id: 900002, count: 20 } ], cooldown: 0, originalCatalogVersion:1 };
  }
  function clientIds(ws, extra) {
    const ids = new Set(clientItemIds);
    for (const id of shopItemIds) ids.add(id);
    for (const id of petIds) ids.add(id);
    for (const id of localCatalogIds) ids.add(id);
    for (const row of mallRows) ids.add(row.itemId);
    for (const it of ws?.role?.inventory?.slots || []) ids.add(it.id);
    for (const id of extra || []) ids.add(id);
    return ids;
  }
  function definitions(ws, extra) {
    const ids = clientIds(ws, extra);
    const essential = new Set([...localCatalogIds, ...clientItemIds]);
    for (const row of mallRows) essential.add(row.itemId);
    for (const it of ws?.role?.inventory?.slots || []) essential.add(it.id);
    for (const id of extra || []) essential.add(id);
    const pool = defs.filter(d => ids.has(d.id));
    const list = [...pool.filter(d => essential.has(d.id)), ...pool.filter(d => !essential.has(d.id))];
    for (let off = 0; off < list.length; off += 300) {
      const chunk = list.slice(off, off + 300);
      send(ws, 240, w => {
        w.u16(chunk.length);
        for (const d of chunk) {
        const baseFlags = d.flags ?? (d.salePrice ? 3 : 0);
        const flags = description(d.id) ? (baseFlags | 8) : baseFlags;
        w.i32(d.id).u8(d.kind ?? 1).u16(d.limitGrade ?? 1).str(d.name).u8(d.party || 0).i32(d.position || 0);
        for (const key of ['attack','defence','crit','dodge']) w.f64(d[key] || 0);
        w.i32(d.attackSpeed||0).i32(d.moveSpeed||0).f64(d.hp||0).f64(d.mp||0).i32(d.sp||0)
          .i32(d.icon).i32(d.iconBig??d.icon).i32(d.model||0).i32(d.coolingTime??1000)
          .u8(d.publicType??1).i32(d.publicTime??1000).i32(d.stack||99).i32(d.buyPrice||0).i32(d.salePrice||0)
          .u8(flags).i32(d.durability||0).u16(d.drugType||0).i32(d.drugValue??d.value??0);
        for(let i=0;i<7;i++) w.i32(d.optMax?.[i]||0);
        }
      });
    }
  }
  function menus(ws) {
    send(ws,1660,w=>{w.u16(originalMall.items.length);for(const d of originalMall.items)w.i32(d.id).u16(d.menu||0);});
  }
  function writeInstance(w,it) {
    const d=defs.find(x=>x.id===it.id), gear=d?.kind===2;
    const quality=it.quality ?? (gear?d?.quality??2:0);
    const stars=it.stars ?? (gear?d?.presetStars??[1,1,1]:[]);
    const opts=it.opts ?? (gear?d?.presetOpts??[{type:9,val:2},{type:9,val:3}]:[]);
    const innate=it.innate ?? (gear?d?.presetInnate??6:0);
    const durMax=it.durMax ?? (gear?(d.durability||150):0);
    const dur=it.dur ?? durMax;
    w.i16(it.slot).i32(it.id).i32(it.count||1).u8(quality).u8(it.bind===false?0:1).i32(dur).u8(innate);
    w.u8(stars.length);for(const s of stars)w.u8(s);
    w.u8(opts.length);for(const o of opts)w.u8(o.type).i32(o.val);
    w.i32(durMax);
    const gems=it.gems||[];w.u8(gems.length);for(const g of gems)w.i32(g.id).u8(g.type).i32(g.val);
    w.u8(0).u8(it.cvType||0).u8(it.cvVal||0);
  }
  function snapshot(ws) {
    init(ws.role);
    const inv = ws.role.inventory;
    send(ws, 241, w => {
      w.u8(2).u8(inv.pages).u16(inv.slots.filter(it=>it.slot>=100).length);
      for(const it of inv.slots.filter(it=>it.slot>=100)) writeInstance(w,it);
    });
  }
  function body(ws) {
    const worn=ws.role.inventory.slots.filter(it=>it.slot<100);
    send(ws,241,w=>{
      w.u8(1).u8(1).u16(worn.length);
      for(const it of worn) writeInstance(w,it);
    });
  }
  function bonuses(r) {
    const result={atk:0,def:0,hp:0,weaponAtk:0,armorDef:0};
    for(const it of r.inventory.slots.filter(it=>it.slot<100)) {
      const d=defs.find(d=>d.id===it.id);
      if(d?.position===it.slot) {result.atk+=d.attack||0;result.def+=d.defence||0;result.hp+=d.hp||0;if(d.position===1)result.weaponAtk+=d.attack||0;else result.armorDef+=d.defence||0;}
    }
    return result;
  }
  function add(r,d,count,attributes = {}) {
    const inv=r.inventory,limit=d.stack||99,bag=inv.slots.filter(it=>it.slot>=100);
    const stacks=bag.filter(it=>it.id===d.id&&(it.bind===false)===(attributes.bind===false));
    if(stacks.reduce((n,it)=>n+limit-it.count,0)+(inv.pages*30-bag.length)*limit<count)return false;
    let left=count;
    for(const it of stacks){const n=Math.min(limit-it.count,left);it.count+=n;left-=n;}
    for(let slot=100;left>0;slot++)if(!inv.slots.some(it=>it.slot===slot)){
      const n=Math.min(limit,left);inv.slots.push({slot,id:d.id,count:n,...attributes});left-=n;
    }
    return true;
  }
  function wallet(ws) {send(ws,850,w=>w.f64(ws.role.wallet.gold).f64(ws.role.wallet.locked).f64(0));}
  const mallLimits=new Map((originalMall.limits||[]).flatMap(t=>t.rows.map(row=>[row.id,row.limit])));
  function limitState(r) {
    const day=new Date(Date.now()+7*3600000).toISOString().slice(0,10);
    if(r.mallPurchases?.day!==day)r.mallPurchases={day,rows:{}};
    return r.mallPurchases.rows;
  }
  function limitStateDay(r) { limitState(r);return r.mallPurchases.day; }
  function limits(ws,tab) {
    const purchases=limitState(ws.role),rows=mallRows.filter(row=>row.tab===tab&&mallLimits.has(row.id));
    send(ws,855,w=>{w.u8(tab).u32(Math.max(1,Math.ceil((Date.parse(limitStateDay(ws.role))+86400000-7*3600000-Date.now())/1000))).u16(rows.length);for(const row of rows)w.i32(row.id).i32(mallLimits.get(row.id)).i32(purchases[row.id]||0);});
  }
  function mall(ws,id,b) {
    const sizes={840:5,841:8,842:5,843:4,844:0};
    if(b.length!==sizes[id])throw Error('mall packet length');
    if(id===843) { send(ws,112,w=>w.u8(1).str('TPoint local dùng thử, không hỗ trợ rút/nạp tiền thật.'));return true; }
    if(id===844){send(ws,854,w=>w.f64(0).f64(0).u8(0).i32(0));return true;}
    if(id===840) {
      const tab=b[0],captured=originalMall.tabs.find(t=>t.tab===tab),rows=captured?.rows||[];
      send(ws,851,w=>{w.u8(tab).u32(captured?.hash||1).u8(1).u16(rows.length);for(const row of rows)w.i32(row.id).i32(row.itemId).i32(row.price).i32(row.origin).u8(+row.hot).u8(+row.off).str(row.name).i32(row.iconBig).str(row.effect).str(row.desc);});
      limits(ws,tab);
      wallet(ws);return true;
    }
    const row=mallRows.find(row=>(id===841?row.id:row.itemId)===b.readInt32BE());
    if(!row)return true;
    const d=defs.find(d=>d.id===row.itemId);
    if(id===842){send(ws,853,w=>w.i32(row.id).i32(d.id).i32(row.price).i32(mallLimits.has(row.id)?Math.max(0,mallLimits.get(row.id)-(limitState(ws.role)[row.id]||0)):-1).u8(row.tab).str(row.name).i32(row.iconBig).str(row.effect));return true;}
    const count=b.readInt32BE(4),cost=count*row.price,key=row.tab===5?'locked':'gold',purchases=limitState(ws.role);
    if(mallLimits.has(row.id)&&(purchases[row.id]||0)+count>mallLimits.get(row.id)){send(ws,112,w=>w.u8(1).str('Đã vượt giới hạn mua hôm nay.'));return true;}
    if(count<1||count>9999||cost>ws.role.wallet[key]||!add(ws.role,d,count)){
      send(ws,112,w=>w.u8(1).str('Không đủ TPoint hoặc chỗ trống trong túi.'));return true;
    }
    ws.role.wallet[key]-=cost;purchases[row.id]=(purchases[row.id]||0)+count;save();wallet(ws);snapshot(ws);limits(ws,row.tab);
    send(ws,852,w=>w.i32(d.id).u8(1).u8(key==='locked'?2:1).i32(count));return true;
  }
  function login(ws) {
    init(ws.role); definitions(ws);menus(ws);
    // Keep expansion free on the local server, including the original paid tiers.
    send(ws, 1441, w => {
      w.u8(MAX_PAGES - 1);
      for (let page = 2; page <= MAX_PAGES; page++) w.u8(page).i32(900013).i32(0);
    });
    snapshot(ws);body(ws);wallet(ws);
  }
  const scenes = new Map();
  const shopMarks=['Thuốc','Tạp Hóa','Thợ Rèn','Gấm Vóc','Trang Sức','Luyện Ngựa','Thú Cưỡi','Vũ Khí','Bí Kíp'];
  const petIds=new Set([1218,1224,2022,1230,9120,30401,30402,121101,122101,123101,124101,1007,1008,1009,1011,1227]);
  const petPrices={
    30401:100,30402:150,900020:100,900025:150,
    121101:1000,122101:1000,123101:1000,124101:1000,
    1218:1000,1224:1000,2022:1000,1230:1000,9120:1000,
    1007:1000,1008:1000,1009:1000,1011:1000,1227:1000
  };
  function merchant(r, id) {
    if (!scenes.has(r.scene)) {
      try { scenes.set(r.scene, require('../../../resolved-data/scene/' + r.scene + '.json')); }
      catch { return null; }
    }
    return scenes.get(r.scene).npcs?.find(n => n.id === id && (n.shop != null || (n.type === 3 && shopMarks.includes(n.nickname))) && Math.max(Math.abs(n.x-r.x),Math.abs(n.y-r.y)) <= 8);
  }
  function shop(ws,id,b) {
    const sizes={300:4,266:4,267:12,268:14};
    if(b.length!==sizes[id]) throw Error('shop packet length');
    const r=ws.role, npc=merchant(r,b.readInt32BE());
    const notice=text=>send(ws,112,w=>w.u8(1).str(text));
    if(!npc) { notice('Hãy đến gần tiệm Thuốc hoặc Tạp Hóa để mua bán.'); return true; }
    const mark = npc.nickname || (npc.name.includes('Tạp Hóa') ? 'Tạp Hóa' : '');
    const type=({'Thuốc':4,'Tạp Hóa':5,'Thợ Rèn':1,'Gấm Vóc':3,'Trang Sức':3,'Luyện Ngựa':6,'Thú Cưỡi':6,'Vũ Khí':1,'Bí Kíp':4})[mark] || 5;
    const stock=String(npc.shop??'').split(',').map(Number).filter(Boolean);
    const listed=stock.length?defs.filter(d=>stock.includes(d.id)&&!originalIds.has(d.id)).map(d=>({...d,buyPrice:d.buyPrice||100})):null;
    const localStock=shopMarks.includes(mark)?defs.filter(d=>localCatalogIds.has(d.id)&&!originalIds.has(d.id) && d.buyPrice && (d.shopType || 4)===(type===5?4:type)):[];
    const goods=type===6?defs.filter(d=>petIds.has(d.id)).map(d=>({...d,buyPrice:petPrices[d.id]||d.buyPrice||1000})):listed?[...listed,...localStock.filter(s=>!listed.some(l=>l.id===s.id))]:localStock;
    if(id===300) {
      const funcs = [{ id: 1, name: 'Mua bán vật phẩm', kind: 1 }];
      if (type === 6) funcs.push({ id: 35, name: 'Giao diện thú cưỡi', kind: 0 });
      send(ws,320,w=>{
        w.i32(npc.id).i32(npc.icon).i32(type);
        w.u8(funcs.length);
        for (const f of funcs) w.i32(f.id).str(f.name).u8(f.kind);
        w.u8(0).u8(0).u8(1).u8(0);
      });
      return true;
    }
    if(id===266) {
      ws.itemShop={npcId:npc.id,scene:r.scene};
      send(ws,246,w=>{w.i32(npc.id).u8(type).u16(goods.length);for(const d of goods)w.i32(d.id).i32(d.buyPrice);});
      return true;
    }
    if(ws.itemShop?.npcId!==npc.id || ws.itemShop.scene!==r.scene) return true;
    const itemId=b.readInt32BE(4), count=b.readInt32BE(8),d=defs.find(d=>d.id===itemId);
    if(!d || count<1 || count>9999) return true;
    const inv=r.inventory;
    let amount;
    if(id===267) {
      const offer=goods.find(g=>g.id===itemId);
      if(!offer) {notice('Tiệm không bán vật phẩm này.');return true;}
      amount=(type===6?(petPrices[d.id]||d.buyPrice||1000):offer.buyPrice)*count;
      if(r.copper<amount) {notice('Không đủ đồng.');return true;}
      if(!add(r,d,count)){notice('Túi đồ không đủ chỗ.');return true;}
      r.copper-=amount;
    } else {
      const it=inv.slots.find(it=>it.slot===b.readInt16BE(12));
      if(!d.salePrice || !it || it.id!==itemId || it.count<count || !valid(r,it.slot)) return true;
      // Inventory instances are bound in this local protocol; match client half-price calculation.
      amount=Math.floor(d.salePrice*count*0.5);
      if(!Number.isSafeInteger(r.copper+amount)) return true;
      it.count-=count;inv.slots=inv.slots.filter(it=>it.count>0);r.copper+=amount;
    }
    save();snapshot(ws);self(ws);sheet(ws);
    send(ws,247,w=>w.u8(id===267?1:2).i32(itemId).i32(count).f64(amount));
    return true;
  }
  function handle(ws,id,b) {
    if (![260,261,262,263,264,265,266,267,268,269,300,840,841,842,843,844,1663].includes(id)) return false;
    if (!canHandlePacket(ws.role,id,b)) { console.warn(`[death-state] rejected packet=${id} role=${ws.role?.id ?? 'unknown'}`); send(ws,112,w=>w.u8(1).str('Không thể thực hiện khi đã tử vong.')); return true; }
    const r=ws.role; init(r);
    if([840,841,842,843,844].includes(id)) return mall(ws,id,b);
    if([266,267,268,300].includes(id)) return shop(ws,id,b);
    const inv=r.inventory, slots=inv.slots;
    const notice = text => send(ws,112,w=>w.u8(1).str(text));
    if(id===1663) { if(!b.length || b.length!==1+b[0]*4) throw Error('item definitions length'); const asked=[];for(let i=0;i<b[0];i++)asked.push(b.readInt32BE(1+i*4));definitions(ws,asked);menus(ws); return true; }
    if(id===269) { if(b.length!==4) throw Error('item desc length'); const itemId=b.readInt32BE();send(ws,249,w=>w.i32(itemId).str(description(itemId))); return true; }
    const sizes={260:10,261:5,262:2,263:6,264:0,265:0};
    if(b.length!==sizes[id]) throw Error('inventory packet length');
    if(id===265) {
      if(inv.pages >= MAX_PAGES) { notice('Rương đã mở tối đa 300 ô.'); return true; }
      inv.pages++;
      save();
      send(ws,248,w=>w.u8(inv.pages));
      snapshot(ws);
      notice('Đã mở rộng rương: ' + inv.pages * 30 + ' ô (miễn phí trên server local).');
      return true;
    }
    const slot = id===260?b.readInt16BE(4):b.length?b.readInt16BE(0):0;
    const item=slots.find(it=>it.slot===slot);
    const empty=()=>{for(let s=100;s<100+inv.pages*30;s++) if(!slots.some(it=>it.slot===s)) return s; return null;};
    if(id===261 && b[2]===1) {
      const d=defs.find(d=>d.id===item?.id);
      if(!item||!d||d.kind!==2){notice('Không tìm thấy trang bị hợp lệ.');return true;}
      if((r.level||1)<(d.limitGrade||0)){notice('Chưa đủ cấp mặc trang bị.');return true;}
      if(d.party&&d.party!==r.party){notice('Trang bị không thuộc môn phái của bạn.');return true;}
      const target=b.readInt16BE(3)||d.position;
      if(!valid(r,slot)||item.count!==1||!Number.isInteger(d.position)||d.position<1||d.position>20||target!==d.position||slots.filter(it=>it.slot===slot).length!==1){notice('Vị trí trang bị không hợp lệ.');return true;}
      const worn=slots.filter(it=>it.slot===target),old=worn[0],oldDef=defs.find(d=>d.id===old?.id);
      if(worn.length>1||(old&&(old.count!==1||oldDef?.kind!==2||oldDef.position!==target))){notice('Vị trí trang bị hiện tại không hợp lệ.');return true;}
      // Validate both instances and their destinations before changing either slot.
      if(old)old.slot=slot;item.slot=target;
      save();snapshot(ws);body(ws);self(ws);sheet(ws);return true;
    }
    if(id===261 && item) {
      if(slot<100 && b[2]===2) {
        let target=b.readInt16BE(3);if(target===0)target=empty();
        if(valid(r,target)&&!slots.some(it=>it.slot===target)){
          item.slot=target;save();snapshot(ws);body(ws);self(ws);sheet(ws);
        }
        return true;
      }
    }
    if(id===264) {
      const worn=slots.filter(it=>it.slot<100);
      const bag=slots.filter(it=>it.slot>=100).sort((a,b)=>a.id-b.id||a.slot-b.slot);
      const merged=[];
      for(const it of bag) { let left=it.count;const limit=defs.find(d=>d.id===it.id)?.stack||99; for(const old of merged) if(old.id===it.id && old.count<limit) { const n=Math.min(limit-old.count,left);old.count+=n;left-=n; } if(left) merged.push({...it,count:left}); }
      inv.slots=[...worn,...merged.map((it,i)=>({...it,slot:100+i}))];
    } else if(!item || !valid(r,slot)) return true;
    else if(id===262) slots.splice(slots.indexOf(item),1);
    else if(id===263) {
      const count=b.readInt32BE(2), target=empty();
      if(count<=0 || count>=item.count || target===null) return true;
      item.count-=count;slots.push({...item,slot:target,count});
    } else if(id===261) {
      let target=b.readInt16BE(3);
      if(b[2]!==2) { notice('Vật phẩm này không phải trang bị.'); return true; }
      if(target===0) target=empty();
      if(!valid(r,target)||target===slot) return true;
      const other=slots.find(it=>it.slot===target);
      if(other?.id===item.id) { const n=Math.min((defs.find(d=>d.id===item.id)?.stack||99)-other.count,item.count);other.count+=n;item.count-=n; }
      else { if(other) other.slot=slot; item.slot=target; }
    } else if(id===260) {
      const d=defs.find(d=>d.id===item.id), count=b.readInt32BE(6);
      if(!d || b.readInt32BE(0)!==item.id || count<1 || count>item.count) return true;
      if(useMount?.(ws,item)){inv.slots=inv.slots.filter(it=>it.count>0);snapshot(ws);return true;}
      if(useBuff?.(ws,item,d,description(item.id),count,notice)){
        inv.slots=inv.slots.filter(it=>it.count>0);snapshot(ws);return true;
      }
      const learnt=bookSkills.get(item.id);
      if(learnt){
        if(r.known?.[learnt.id]){notice('Võ công này đã được học.');return true;}
        if((r.level||1)<(learnt.needLevel||1)){notice('Cần đạt cấp '+learnt.needLevel+' để học '+learnt.name+'.');return true;}
        if(learnt.party && learnt.party!==r.party){notice('Võ công này không thuộc môn phái của bạn.');return true;}
        r.known ||= {};
        r.known[learnt.id]={level:1,slot:0};
        item.count--;
        inv.slots=slots.filter(it=>it.count>0);
        save();snapshot(ws);onLearn?.(ws);
        notice('Học được '+learnt.name+'.');
        return true;
      }
      if([1013,9249,1018,1019].includes(item.id)) {
        if(!ws.ready || !ws.entity || count!==1)return true;
        if(item.id===1013||item.id===9249){
          const next=inv.pages+1;
          if((item.id===1013&&next>5)||(item.id===9249&&(next<6||next>7))){notice('Bùa thường mở trang 2–5; bùa Cao mở trang 6–7.');return true;}
          inv.pages++;send(ws,248,w=>w.u8(inv.pages));
        } else if(item.id===1018){
          const worn=slots.filter(it=>it.slot<100&&it.durMax>0&&it.dur<it.durMax);
          if(!worn.length){notice('Trang bị không có độ bền cần hồi phục.');return true;}
          for(const it of worn)it.dur=it.durMax;body(ws);
        } else {
          if((r.combat?.pvpUntil||0)>Date.now() || Math.max(r.combat?.castUntil||0,r.combat?.inCombatUntil||0)>Date.now() || (r.combat?.hp??stats(r).hp)<=0){notice('Không thể hồi thành khi đang chiến đấu hoặc đã tử vong.');return true;}
          if(!transfer?.(ws,20002)){notice('Chưa tìm được điểm hồi thành hợp lệ.');return true;}
        }
        item.count--;inv.slots=slots.filter(it=>it.count>0);save();snapshot(ws);return true;
      }
      const consumable = consumables[item.id];
      if (consumable) {
        if (consumable.type === 'zhenqi') {
          r.zhenqi ||= { now: 1000, max: 1000000 };
          if (r.zhenqi.now >= r.zhenqi.max) { notice('Chân khí đã đạt tối đa.'); return true; }
          const gain = consumable.value * count;
          r.zhenqi.now = Math.min(r.zhenqi.max, r.zhenqi.now + gain);
          item.count -= count;
          send(ws, 751, w => w.i32(r.zhenqi.now).i32(r.zhenqi.max).u8(0).u16(0).u8(0));
          notice(`Đã tăng ${gain.toLocaleString()} Chân khí.`);
          inv.slots = slots.filter(it => it.count > 0);
          save(); snapshot(ws); return true;
        }
        if (inv.cooldown > Date.now()) return true;
        const max = stats(r), key = consumable.type;
        const current = key === 'mp' ? mana(ws) : Math.min(max[key], r.combat[key] ?? max[key]);
        const used = current >= max[key] ? 1 : Math.min(count, Math.ceil((max[key] - current) / consumable.value));
        r.combat[key] = Math.min(max[key], current + consumable.value * used);
        item.count -= used;
        inv.cooldown = Date.now() + 1000;
        send(ws, 245, w => w.u8(2).i32(item.id).i32(1000).i32(900001).i32(1000));
        self(ws); sheet(ws); resources?.(ws);
        notice(`Đã sử dụng ${d?.name || 'dược phẩm'}.`);
        inv.slots = slots.filter(it => it.count > 0);
        save(); snapshot(ws); return true;
      }
      if (item.id === 7004) {
        if (!ws.ready || !ws.entity || count < 1 || count > item.count) return true;
        const emptySlots = (inv.pages * 30) - inv.slots.filter(s => s.slot >= 100).length;
        if (emptySlots < 2) {
          notice('Túi đồ sắp đầy, vui lòng dọn ít nhất 2 ô trống để mở Túi Phúc.');
          return true;
        }
        const used = Math.min(count, 1);
        item.count -= used;
        r.wallet ??= { gold: 1000, locked: 0 };
        const goldGain = 500 * used;
        const copperGain = 10000 * used;
        r.wallet.locked = (r.wallet.locked || 0) + goldGain;
        r.copper = (r.copper || 0) + copperGain;

        const gifts = [
          { id: 1015, count: 1 * used },
          { id: 30401, count: 2 * used },
          { id: 900001, count: 5 * used },
          { id: 900002, count: 5 * used },
          { id: 3004, count: 1 * used },
        ];
        for (const g of gifts) {
          const gd = defs.find(d => d.id === g.id);
          if (gd) add(r, gd, g.count);
        }

        inv.slots = slots.filter(it => it.count > 0);
        save();
        snapshot(ws);
        wallet(ws);
        self(ws);
        sheet(ws);
        notice(`Đã mở Túi Phúc! Nhận: ${goldGain.toLocaleString()} TPoint khóa, ${copperGain.toLocaleString()} Đồng, 1 Bùa Bế Quan, 2 Cỏ Khô, 5 Kim Sang Dược, 5 Nội Lực Đan, 1 Chùy Lam.`);
        return true;
      }
      if(originalIds.has(item.id)){notice('Vật phẩm gốc đã có trong túi; hiệu ứng sử dụng này chưa được triển khai trên server local.');return true;}
      if(!d || ![900001,900002].includes(d.id) || !d.drugType || b.readInt32BE(0)!==item.id || count<1 || count>item.count) return true;
      if(inv.cooldown>Date.now()) return true;
      const max=stats(r), key=d.drugType===16?'hp':'mp';
      const current=key==='mp'?mana(ws):Math.min(max.hp,r.combat.hp??max.hp);
      if(current>=max[key]) { notice('Sinh lực/nội lực đã đầy.'); return true; }
      const used=Math.min(count,Math.ceil((max[key]-current)/d.value));
      r.combat[key]=Math.min(max[key],current+d.value*used);item.count-=used;inv.cooldown=Date.now()+1000;
      send(ws,245,w=>w.u8(2).i32(900001).i32(1000).i32(900002).i32(1000));
      self(ws);sheet(ws);resources?.(ws);
    }
    inv.slots=inv.slots.filter(it=>it.count>0);
    save();snapshot(ws);return true;
  }
  function writeItem(w,it){writeInstance(w,it);}
  function mountGear(ws,m,slot,equip){
    const r=ws.role;init(r);const inv=r.inventory;
    if(equip){const it=inv.slots.find(v=>v.slot===slot&&slot>=100),d=defs.find(v=>v.id===it?.id);
      if(!it||it.count!==1||d?.kind!==2||d.position<21||d.position>31)return 'Cần chọn đúng trang bị thú cưỡi trong túi.';
      if((d.limitGrade||1)>(r.level||1))return 'Chưa đủ cấp mặc trang bị.';
      const old=m.gear.find(v=>v.slot===d.position);m.gear=m.gear.filter(v=>v!==old);inv.slots=inv.slots.filter(v=>v!==it);m.gear.push({...it,slot:d.position});if(old)inv.slots.push({...old,slot});
    }else{const it=m.gear.find(v=>v.slot===slot);if(!it)return 'Không tìm thấy trang bị thú.';let target;for(let i=100;i<100+inv.pages*30;i++)if(!inv.slots.some(v=>v.slot===i)){target=i;break;}if(target===undefined)return 'Túi đồ đã đầy.';m.gear=m.gear.filter(v=>v!==it);inv.slots.push({...it,slot:target});}
    return null;
  }
  function mountBonuses(m){const out=Array(9).fill(0);for(const it of m.gear||[]){const d=defs.find(v=>v.id===it.id);if(!d)continue;for(const [i,key]of [[0,'hp'],[1,'mp'],[2,'sp'],[3,'attack'],[4,'defence'],[5,'crit'],[6,'dodge'],[8,'moveSpeed'],[7,'attackSpeed']])out[i]+=d[key]||0;}return out;}
  function consume(r, slot, count) {
    init(r);
    const it = r.inventory.slots.find(v => v.slot === slot && v.slot >= 100);
    if (!it || it.count < count || !Number.isSafeInteger(count) || count <= 0) return false;
    it.count -= count;
    r.inventory.slots = r.inventory.slots.filter(v => v.count > 0);
    return true;
  }
  function hasItem(r, slot, count) {
    init(r);
    const it = r.inventory.slots.find(v => v.slot === slot && v.slot >= 100);
    return it && it.count >= count ? it : null;
  }
  const api = {init,login,handle,snapshot,bonuses,writeItem,mountGear,mountBonuses,consume,hasItem,wallet,
    grant(r,id,count,source = {}){
      init(r);
      const d=defs.find(d=>d.id===id), attributes=typeof source?.bind==='boolean'?{bind:source.bind}:{};
      return !!d&&Number.isSafeInteger(count)&&count>0&&add(r,d,count,attributes);
    },
    hasSpace(r,id,count,source){
      const preview = { ...r, inventory: structuredClone(r.inventory) };
      return api.grant(preview,id,count,source);
    },
    transaction(r,fn){ return transaction(r,fn,api,save); }
  };
  return api;
};

module.exports.itemDefinitions=defs;
module.exports.transaction = transaction;
module.exports.TransactionAborted = TransactionAborted;
