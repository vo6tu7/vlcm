const {test}=require('node:test'),assert=require('node:assert/strict');
const {World}=require('../src/world/world.cjs');
const {Writer}=require('../src/network/codec.cjs');

function setup(){
 const packets=[];
 const send=(ws,id,fn)=>{const w=new Writer();fn(w);packets.push({ws,id,b:w.bytes()});};
 const ws={ready:true,readyState:1,role:{id:100001,level:1,party:1,scene:20001,x:90,y:94}};
 const world=new World({enter:()=>{},leave:()=>{}});
 const game=require('../src/gameplay/gameplay.cjs')({send,clients:new Set([ws]),world,save:()=>{}});
 game.init(ws.role);
 ws.entity={id:ws.role.id,scene:20001,x:90,y:94,peer:ws};
 world.add(ws.entity);
 return {ws,game,packets};
}

test('a dead role with no pending timer is revived on the next tick',()=>{
 const {ws,game,packets}=setup();
 ws.role.combat.hp=0;
 game.tick(ws);
 assert.ok(ws.role.combat.hp>0,'hp restored');
 assert.equal(ws.role.combat.reviveAt,undefined);
 assert.ok(packets.some(p=>p.id===112),'notice sent');
 assert.ok(packets.some(p=>p.id===110),'hp broadcast');
 game.effects.close();game.jump.close();
});

test('revive waits for the death delay',()=>{
 const {ws,game}=setup();
 ws.role.combat.hp=0;
 ws.role.combat.reviveAt=Date.now()+5000;
 game.tick(ws);
 assert.equal(ws.role.combat.hp,0,'still dead before the timer elapses');
 ws.role.combat.reviveAt=Date.now()-1;
 game.tick(ws);
 assert.ok(ws.role.combat.hp>0,'revived after the timer');
 game.effects.close();game.jump.close();
});

test('a living role is left untouched',()=>{
 const {ws,game}=setup();
 ws.role.combat.hp=5;
 game.tick(ws);
 assert.equal(ws.role.combat.hp,5);
 assert.equal(ws.role.combat.reviveAt,undefined);
 game.effects.close();game.jump.close();
});
