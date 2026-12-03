function Jn(a0){
let {
  pane:a1,now:a2
  }
  =a0,a3=null,a4=0x0,a5=0x0,a6=0x0,a7=!0x1,a8=new G(a2);
  c(a1,"nen-boss",0x4e,0x82,0x464,0x224);
  let a9=c(a1,"boss-hoa",0x4e,0x216,0xfa,0x91);
  U["heads"]["forEach"]((au,av)=>d(a1,au,"mhd-ngoc mhd-giua",gn[av][0x0],134.5,gn[av][0x1],0x1b));
  let aa=n("div","mk-abs");
  a1["append"](aa);
  let ab=o(n("div","mhd-chan-dung"),{
  'x':0x83,'y':0xb6
  }
  ),ac=n("div","mk-abs");
  ab["append"](ac),a1["append"](ab);
  let ad=(au,av,aw)=>{
  let ax=q(t(o(n("button","mhd-mui "+au),{
    'x':av,'y':0x27f,'w':17.5,'h':0x23
    }
    ),17.5,0x23));
    return ax["type"]="button",ax["addEventListener"]("click",aw),a1["append"](ax),ax;
    
  }
  ,ae=ad("mhd-mui--trai",0x2b8,()=>ak(-0x1)),af=ad("mhd-mui--phai",825.5,()=>ak(0x1));
  c(a1,"trang-o",730.5,641.5,0x50,0x1e);
  let ag=d(a1,"1/1","mhd-so mhd-vang mhd-giua",730.5,0x286,0x50,0x16),ah=e({
  'x':0x58,'y':0x190,'w':0xeb,'h':0x10c,'vao':a1
  }
  ),ai=null;
  function aj(){
  return a3?Math["max"](0x1,Math["ceil"](a3["rows"]["length"]/bn)):0x1;
    
  }
  function ak(au){
  let av=a6+au;
    av>=0x0&&av<aj()&&(a6=av,al());
    
  }
  function al(){
  let au=a3?a3["rows"]:[];
    ag["textContent"]=a6+0x1+'/'+aj(),ae["disabled"]=a6<=0x0,af["disabled"]=a6+0x1>=aj(),aa["textContent"]='',au["slice"](a6*bn,(a6+0x1)*bn)["forEach"]((av,aw)=>{
    let ax=0xaa+0x2e*aw,ay=t(o(n("div","mhd-boss-dong"+(av['id']===a5?" is-chon":'')),{
      'x':0x152,'y':ax,'w':0x360,'h':0x2a
      }
      ),0x360,0x2a,{
      'y':0x4
      }
      );
      ay["dataset"]["vlTap"]='1',ay["dataset"]['id']=String(av['id']);
      let az=av["percent"]>0x0,aA=[av["name"],U["level"]+av["level"],av["map"]["trim"](),az?U["shown"]:U["wait"],av["killer"]],aB=["mhd-vang-hd","mhd-vang-hd","mhd-xanh",az?"mhd-vang-hd":"mhd-xam",av["killerOnline"]?"mhd-vang-hd":"mhd-xam"];
      aA["forEach"]((aC,aD)=>{
      let aE=d(ay,aC,aB[aD]+" mhd-giua mhd-cat",gn[aD][0x0]-0x152,7.5,gn[aD][0x1],0x1b);
        if(aD===0x2){
        let aF=n("span","mhd-ban-do",aE["textContent"]);
          aE["textContent"]='',aE["classList"]["remove"]("mhd-cat"),aE["append"](aF),aF["dataset"]["vlTap"]='1';
          
        }
        aD===0x4&&(aE["classList"]["add"]("mhd-boss-nguoi"),aE["addEventListener"]("click",aG=>E(a0["ctx"],av,aG,{
        'x':gn[0x4][0x0],'y':ax,'w':gn[0x4][0x1],'h':0x2a
        }
        )));
        
      }
      ),ay["addEventListener"]("click",aC=>{
      let aD=ay["querySelector"](".mhd-ban-do"),aE=aD&&aD["getBoundingClientRect"]();
        if(aE&&aC["clientX"]>=aE["left"]&&aC["clientX"]<=aE["right"]&&aC["clientY"]>=aE["top"]&&aC["clientY"]<=aE["bottom"]){
        a0["bus"]["emit"]("travel:to",{
          'sceneId':av["sceneId"],'tx':av['x'],'ty':av['y']
          }
          );
          return;
          
        }
        am(av['id']);
        
      }
      ),aa["append"](ay);
      
    }
    );
    
  }
  function am(au){
  let av=a3&&a3["rows"]["find"](aw=>aw['id']===au);
    if(av){
    a5=au;
      for(let aw of[...aa["children"]])aw["classList"]["toggle"]("is-chon",aw["dataset"]['id']===String(au));
      ao(av),D(ac,null),av["model"]>0x0&&C(av["model"])["then"](ax=>{
      a5===au&&D(ac,ax);
        
      }
      );
      
    }
    
  }
  function ao(au){
  let av=ay=>n("div","mhd-boss-tieu",ay),aw=ay=>n("div","mhd-boss-gach",ay),ax=[av(U["state"])];
    au["percent"]===0x0?(ai=aw(''),ax["push"](aw(U["stateWait"]),ai)):(ai=null,ax["push"](aw(U["alive"]),aw(''+U['hp']+au["percent"]+'%'))),ax["push"](av(U["skill"]),aw('【'+au["skill"]+'】'),av(U["drop"]),aw(au["des"])),ah["noi"]["textContent"]='',ah["noi"]["append"](...ax),as(),ah["capNhat"]();
    
  }
  function ap(au){
  a3=au,a4=a2(),a8["answered"](),a7=!0x1;
    let av=au["rows"];
    a9["classList"]["toggle"]("hidden",av["length"]>0x0);
    let aw=av["find"](ay=>ay['id']===a5)||av[0x0];
    a5=aw?aw['id']:0x0;
    let ax=aw?av["indexOf"](aw):0x0;
    a6=Math["min"](Math["floor"](ax/bn),aj()-0x1),al(),aw?am(aw['id']):(ah["noi"]["textContent"]='',ah["capNhat"]());
    
  }
  function aq(){
  return a3?Math["max"](0x0,a3["secs"]-Math["floor"]((a2()-a4)/0x3e8)):0x0;
    
  }
  function ar(){
  a8["ask"](),a0["socket"]["send"](P["BossInfo"]);
    
  }
  function as(){
  if(a8["due"]()&&a0["socket"]["send"](P["BossInfo"]),!a3)return;
    let au=aq();
    ai&&(ai["textContent"]=''+U["next"]+a3["next"]+'\x20('+O(au)+')'),au===0x0&&a3["secs"]>0x0&&!a7&&(a7=!0x0,ar());
    
  }
  return{
  'nap':ap,'tick':as,'hien':ar
  }
  ;
  
}
var an={
'go':"Đến nhận",'done':"Xong",'doing':"Đang thực hiện",'hint':"Chọn Hoạt động để xem thông tin",'head':"Thông tin hoạt động",'time':"Thời gian",'type':"Hoạt động",'cond':"Điều kiện"
}
,nt={
0x1:"r-exp",0x2:"r-dong",0x3:"r-chan-khi",0x4:"r-chan",0x5:"r-trang-bi"
}
,et=[0x58,0x171,0x289],at=[0x8c,0x131,0x1d6];
