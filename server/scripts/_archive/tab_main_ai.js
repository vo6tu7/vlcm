function ai(){
  a9=g({
    'tieuDe':"Hoạt động",'x':0x2f,'y':0x27,'w':0x4a1,'h':0x29d,'tieuDeW':0x147,'onDong':al
    }
    ),i({
    'x':0x44,'y':0x78,'w':0x478,'h':0x238,'vao':a9['el']
    }
    ),aa=h({
    'ds':sn["map"](ao=>ao["chu"]),'x':0x43,'y':0x48,'buoc':0xbf,'vao':a9['el'],'onChon':ao=>ak(ao)
    }
    ),aa["nodes"]["forEach"]((ao,ap)=>{
    ao["classList"]["add"]("mhd-the-hd"),ao["classList"]["toggle"]("mhd-the-dai",!!sn[ap]["dai"]),ao["append"](n('i',"mhd-cham hidden"));
      
    }
    ),sn["forEach"]((ao,ap)=>{
    let aq=n("div","mhd-pane hidden");
      a9['el']["append"](aq),ao["tab"]?(ad[ap]=tt({
      'tab':ao["tab"],'pane':aq,'socket':a1,'bus':a2,'now':a3,'dong':()=>a9["dong"]()
      }
      ),a6[ao["key"]]&&ad[ap]["nap"](a6[ao["key"]])):ao["key"]==="boss"?(ad[ap]=Jn({
      'pane':aq,'socket':a1,'bus':a2,'now':a3,'ctx':a0
      }
      ),a6["boss"]&&ad[ap]["nap"](a6["boss"])):ao["key"]==="active"?(ae=ag(aq),ad[ap]=ae,ae['ve']()):(af=ah(aq),ad[ap]=af,af['ve'](),af["veHop"]()),ad[ap]["pane"]=aq;
      
    }
    ),aj();
    
  }
  function aj(){
  aa&&aa["nodes"]["forEach"]((ao,ap)=>ao["querySelector"](".mhd-cham")["classList"]["toggle"]("hidden",!a7[sn[ap]["key"]]));
    
  }
  function ak(ao){
  ac>=0x0&&ad[ac]&&ad[ac]["pane"]["classList"]["add"]("hidden"),ac=ao,aa["datChon"](ao),ad[ao]["pane"]["classList"]["remove"]("hidden"),ad[ao]["hien"]();
    
  }
  function al(){
  a0["bus"]["emit"]("daily:active-closed"),clearInterval(ab),ab=0x0;
    
  }
  function am(ao){
  a9||ai();
    let ap=Math["max"](0x0,sn["findIndex"](ar=>ar["key"]===ao)),aq=a9['mo'];
    a9["hien"](),!aq||ac!==ap?ak(ap):ad[ap]["hien"](),ab||(ab=setInterval(()=>ad["forEach"]((ar,as)=>as===ac&&ar["tick"]&&ar["tick"]()),0x3e8));
    
  }
  a2['on']("daily:open",ao=>{
  ao&&sn["some"](ap=>ap["key"]===ao["panel"])&&am(ao["panel"]);
    
  }
  ),a2['on']("daily:data",ao=>{
  a5=ao["store"],a9&&(ao["what"]==="active"&&ae?ae['ve']():ao["what"]==="online"&&af?af['ve']():(ao["what"]==="box"||ao["what"]==="pending")&&af&&af["veHop"]());
    
  }
  ),a2['on']("activity:data",ao=>{
  if(!ao)return;
    let ap=ao["kind"]==="boss"?"boss":(sn["find"](ar=>ar["tab"]===ao["data"]["tab"])||{
    
    }
    )["key"];
    if(!ap)return;
    a6[ap]=ao["data"];
    let aq=sn["findIndex"](ar=>ar["key"]===ap);
    a9&&ad[aq]&&ad[aq]["nap"](ao["data"]);
    
  }
  ),a2['on']("activity:dot",ao=>{
  ao&&ao["dots"]&&(Object["assign"](a7,ao["dots"]),aj());
    
  }
  ),a2['on']("daily:hint",ao=>{
  a7={
    ...a7,'active':!!ao["active"],'online':!!(ao["login"]||ao["pending"]||ao["box"])
    }
    ,aj();
    
  }
  ),a2['on']("net:state",ao=>{
  ao&&ao["state"]==="closed"&&(a7={
    
    }
    ,aj());
    
  }
  );
  
}
export{
It as dung
}
;
