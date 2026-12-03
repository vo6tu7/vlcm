const {test}=require('node:test'),assert=require('node:assert/strict');
const {Writer}=require('../src/network/codec.cjs');
const scene=require('../../resolved-data/scene/20002.json');
test('VCM quest 5400: NPC 1090 sells Đùi Gà, objective counts and turn-in rewards',()=>{
 const npcs=scene.npcs||scene;
 const packets=[];
 const send=(ws,id,fn)=>{const w=new Writer();fn(w);packets.push({id,b:w.bytes()});};
 const ws={ready:true,role:{level:10,party:1,scene:20002,x:108,y:19,copper:1000,exp:0,
   inventory:{pages:1,slots:[]},tasks:{active:{},completed:{5300:Date.now()}}}};
 const inv=require('../src/gameplay/inventory.cjs')({send,save:()=>{},stats:()=>({}),mana:()=>0,
   self:()=>{},sheet:()=>{},useBuff:()=>{},useMount:()=>{},transfer:()=>{},resources:()=>{},onLearn:()=>{}});
 const tasks=require('../src/gameplay/tasks.cjs')({send,save:()=>{},
   scenes:new Map([[20002,{npcs}]]),reward:(r,e,c)=>{r.exp+=e;r.copper+=c},onChange:()=>{},
   inventory:{grant:()=>true,snapshot:()=>{}}});
 const action=(npc,id)=>new Writer().i32(npc).i32(id).bytes();
 inv.init(ws.role);

 // Talking to the innkeeper must expose the trade line and quest 5400.
 assert.equal(tasks.handle(ws,300,new Writer().i32(1090).bytes()),true);
 const menu=packets.filter(p=>p.id===320).at(-1);
 assert.ok(menu,'packet 320');
 assert.equal(menu.b.readInt32BE(0),1090);
 assert.equal(menu.b.readInt32BE(8),5,'shop type');
 assert.equal(menu.b[12],1,'shop line present');

 // The shop stock comes from the VCM function_shop list and is priced.
 assert.equal(inv.handle(ws,266,new Writer().i32(1090).bytes()),true);
 const list=packets.filter(p=>p.id===246).at(-1);
 assert.ok(list,'packet 246');
 assert.equal(list.b.readUInt16BE(5),1);
 assert.equal(list.b.readInt32BE(7),20005);
 assert.equal(list.b.readInt32BE(11),50);

 // Buy one portion of chicken.
 const buy=new Writer().i32(1090).i32(20005).i32(1).bytes();
 assert.equal(inv.handle(ws,267,buy),true);
 assert.equal(ws.role.copper,950);
 assert.equal(ws.role.inventory.slots.filter(it=>it.id===20005).reduce((n,it)=>n+it.count,0),1);
 const done=packets.filter(p=>p.id===247).at(-1);
 assert.equal(done.b[0],1);

 // Accept 5400 (premise 5300 done), the bought item completes the objective.
 assert.equal(tasks.handle(ws,302,action(1090,5400)),true);
 assert.ok(ws.role.tasks.active[5400]);
 tasks.refresh(ws);
 const progress=packets.filter(p=>p.id===322&&p.b.readInt32BE(0)===5400).at(-1);
 assert.ok(progress,'packet 322');
 assert.equal(progress.b[4],2,'objective ready');
 assert.equal(progress.b.readInt32BE(6),1);

 // Turn in at Ăn Mày (NPC 1100).
 ws.role.x=104;ws.role.y=26;
 assert.equal(tasks.handle(ws,304,action(1100,5400)),true);
 assert.ok(ws.role.tasks.completed[5400]);
 assert.equal(ws.role.copper,1050);
 assert.equal(ws.role.exp,150);
 assert.equal(ws.role.inventory.slots.some(it=>it.id===20005),false,'turn-in consumes the chicken');
});
test('VCM quest 5400 stays locked until premise 5300 is completed',()=>{
 const npcs=scene.npcs||scene;
 const ws={ready:true,role:{level:10,party:1,scene:20002,x:108,y:19,copper:1000,
   inventory:{pages:1,slots:[]},tasks:{active:{},completed:{}}}};
 const tasks=require('../src/gameplay/tasks.cjs')({send:()=>{},save:()=>{},
   scenes:new Map([[20002,{npcs}]]),reward:()=>{},onChange:()=>{},
   inventory:{grant:()=>true,snapshot:()=>{}}});
 const action=(npc,id)=>new Writer().i32(npc).i32(id).bytes();
 tasks.handle(ws,302,action(1090,5400));
 assert.equal(ws.role.tasks.active[5400],undefined);
});
