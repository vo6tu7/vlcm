function ah(ao){
  let ap=ot['ol'],aq=new G(a3);
    c(ao,"nen-ol",0x4f,0x81,0x463,0x225),d(ao,ap["dayTitle"],"mhd-tieu",0xc6,0x89,0xe8,0x21),d(ao,ap["loginTitle"],"mhd-tieu",0x2ef,0x89,0x105,0x21);
    let ar=[],as=Dn["map"](([aK,aL])=>{
    let aM=o(n("div","mhd-ol"),{
      'x':aK,'y':aL,'w':0xdc,'h':0xeb
      }
      );
      return ao["append"](aM),aM;
      
    }
    ),au=In["map"](aK=>{
    let aL=o(n("div","mhd-dn"),{
      'x':0x239,'y':aK,'w':0x26f,'h':0x50
      }
      );
      return ao["append"](aL),aL;
      
    }
    ),av=[],aw=Dn["map"](()=>n("div","mk-abs"));
    aw["forEach"](aK=>ao["append"](aK));
    let ax=In["map"](()=>n("div","mk-abs"));
    ax["forEach"](aK=>ao["append"](aK)),d(ao,ap["weekOnline"],"mhd-reu mhd-giua",817.5,0x1de,0x7e);
    let ay=d(ao,ap["days"](0x0),"mhd-so mhd-vang mhd-giua",0x2f8,0x209,0xf0,0x1b),az=(aK,aL,aM,aN)=>{
    d(ao,'',"mhd-mota-dai",aK,0x235,aL,0x64)["append"](H("span","mhd-cam",aM+'\x20'),document["createTextNode"](aN));
      
    }
    ;
    az(0x239,306.5,ap["dayNote"][0x0],ap["dayNote"][0x1]),az(885.5,306.5,ap["weekNote"][0x0],ap["weekNote"][0x1]);
    let aA=o(n("div","mhd-hop-qua hidden"),{
    'x':0x24e,'y':0x1dc,'w':0xbe,'h':0x4c
    }
    ),aB=I(H("button","dl-giftbox","Quà tặng"),V["giftBox"]);
    aB["type"]="button",t(aB,0x3a,0x3e),aB["setAttribute"]("aria-label","Hộp quà online");
    let aC=H("div","mhd-hop-chu mhd-vang"),aD=0x0;
    aB["addEventListener"]("click",()=>{
    aB["disabled"]||(aD=a3(),aB["disabled"]=!0x0,a4(K["BoxClaim"]));
      
    }
    ),aA["append"](aB,aC),ao["append"](aA);
    let aE=o(n("div","mhd-cho-nhan hidden"),{
    'x':0x3c0,'y':0x1da,'w':0xe8,'h':0x50
    }
    ),aF=H("div","mhd-cam",ap["pending"]),aG=n("div","mhd-cho-o");
    aE["append"](aF,aG),ao["append"](aE);
    function aH(){
    if(!a5)return;
      let aK=a5["boxLeft"](a3())>=0x0;
      aD=0x0,aA["classList"]["toggle"]("hidden",!aK);
      let aL=a5["pending"];
      aE["classList"]["toggle"]("hidden",aL["length"]===0x0),aG["textContent"]='',aL["slice"](0x0,0x3)["forEach"]((aM,aN)=>f(aG,aM,aN*0x32,0x0,()=>a4(K["PendingTake"],aO=>aO["i32"](aM['id'])),0x2c)),aJ();
      
    }
    function aI(){
    let aK=a5&&a5["online"];
      if(!aK)return;
      aq["answered"]();
      let aL=Math["floor"](aK["seconds"]/0x3c);
      ar["length"]=0x0,av["length"]=0x0,aK["tiers"]["slice"](0x0,0x4)["forEach"]((aM,aN)=>{
      let [aO,aP]=Dn[aN],aQ=aK["seconds"]>=aM["minutes"]*0x3c;
        as[aN]["className"]="mhd-ol "+(aQ?"is-xong":"is-chua");
        let aR=aw[aN];
        aR["textContent"]='',d(aR,ap["tier"](aM["minutes"]),"mhd-tieu-nho mhd-giua mhd-cat",aO+0xa,aP+0xf,0xc8),d(aR,ap["progress"],"mhd-vang-gd mhd-giua",aO+0x56,aP+0x34,0x30),l({
        'x':aO+0xa,'y':aP+0x54,'w':0xc8,'h':0x8,'giaTri':Math["min"](aL,aM["minutes"]),'toiDa':aM["minutes"],'mau':aQ?"xanh":'do','vao':aR
        }
        ),aM["rewards"]["length"]>0x0&&f(aR,{
        ...aM["rewards"][0x0],'count':0x0
        }
        ,aO+0x50,aP+0x6d),aQ?(c(aR,"muc-tu-dong",aO-0x6,aP+0xb3,0xf9,0x2a),d(aR,ap["auto"],"mhd-ngoc mhd-giua",aO+0x22,aP+0xba,0x98),ar["push"](null)):ar["push"]({
        'e':d(aR,'',"mhd-do-tuoi mhd-giua",aO+0xa,aP+0xba,0xc8),'tr':aM
        }
        );
        
      }
      ),aK["logins"]["slice"](0x0,0x3)["forEach"]((aM,aN)=>{
      let aO=In[aN],aP=aM["state"]===M,aQ=aK["loginDays"]>=aM["day"];
        au[aN]["className"]="mhd-dn "+(aP?"is-xong":aQ?"is-nhan":"is-chua");
        let aR=ax[aN];
        aR["textContent"]='',d(aR,ap["login"](aM["day"]),aQ&&!aP?"mhd-tieu-nho":"mhd-vang",0x24d,aO+0xa,0xc8),d(aR,ap["progress"],aQ&&!aP?"mhd-vang-gd":"mhd-xanh-nhat",0x243,aO+0x2a,0x30),l({
        'x':0x27a,'y':aO+0x34,'w':0xa5,'h':0x8,'giaTri':Math["min"](aK["loginDays"],aM["day"]),'toiDa':aM["day"],'chu':'so','mau':aQ?"xanh":'do','vao':aR
        }
        ),aM["rewards"]["forEach"]((aS,aT)=>{
        let aU=f(aR,aS,0x329+0x41*aT,aO+0xa);
          aU['el']["classList"]["add"]("mhd-dn-o"),aU['el']["style"]["setProperty"]("--hd-k",String(aT));
          
        }
        ),aP?(c(aR,"muc-da-nhan",0x3f1,aO+0x15,0xc9,0x2a),d(aR,ap["claimed"],"mhd-ngoc mhd-giua",0x41b,aO+0x1c,0x69)):j({
        'chu':ap["claim"],'kieu':aQ?"nho-vang":"nho",'x':0x409,'y':aO+0x14,'w':0x87,'h':0x28,'tat':!aQ,'onBam':aQ?()=>a4(K["LoginClaim"],aS=>aS["i32"](aM["day"])):void 0x0,'vao':aR
        }
        );
        
      }
      ),ay["textContent"]=ap["days"](aK["loginDays"]),aJ();
      
    }
    function aJ(){
    if(aq["due"]()&&a4(K["OnlineInfo"]),!a5)return;
      let aK=a3(),aL=a5["boxLeft"](aK);
      aC["textContent"]=aL>0x0?Math["floor"](aL/0x3c)+" phút "+aL%0x3c+" giây":'';
      let aM=aD>0x0&&aK-aD<0xbb8,aN=aB;
      aN["disabled"]=aL!==0x0||aM,aN["classList"]["toggle"]("is-ready",aL===0x0),aN["classList"]["toggle"]("is-wait",aL>0x0);
      let aO=a5["online"];
      if(aO){
      let aP=Math["max"](0x0,Math["floor"]((aK-a5["onlineAt"])/0x3e8));
        ar["forEach"](aQ=>{
        aQ&&(aQ['e']["textContent"]=ap["left"](Math["max"](0x0,aQ['tr']["minutes"]*0x3c-aO["seconds"]-aP)));
          
        }
        );
        
      }
      
    }
    return{
    've':aI,'veHop':aH,'tick':aJ,'hien':()=>{
      aq["ask"](),a4(K["OnlineInfo"]);
        
      }
      
    }
    ;
    
  }
  