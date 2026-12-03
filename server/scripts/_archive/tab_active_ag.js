function ag(ao){
  let ap=ot['nd'],aq=new G(a3);
    c(ao,"nen-nd",0x4e,0x82,0x464,0x224);
    let ar=f(ao,W,0x58,0x8c);
    ar['el']["classList"]["add"]("mhd-xam-anh"),d(ao,ap["hint"],"mhd-vang",0xbf,0x9d,0x12c),d(ao,ap["name"],"mhd-ngoc mhd-giua",0x62,234.5,0xc8),d(ao,ap["grade"],"mhd-ngoc mhd-giua",0x136,234.5,0x60),d(ao,ap["once"],"mhd-ngoc mhd-giua",0x198,234.5,0x82),d(ao,ap["update"],"mhd-xanh",0x107,0x281,0xc8),d(ao,ap["today"],"mhd-vang",0x262,0x88,0xc8);
    let as=d(ao,'0',"mhd-so mhd-so-lon mhd-vang mhd-giua",0x272,0xa3,0x64,0x22),au=m({
    'x':0x2f3,'y':0x9e,'tong':0xa,'sang':0x0,'buoc':0x22,'vao':ao
    }
    ),av=j({
    'chu':ap["check"],'kieu':"nho-vang",'x':0x444,'y':0x96,'w':0x64,'h':0x28,'onBam':()=>a4(K["ActiveCheck"]),'vao':ao
    }
    ),aw=aE=>0x25e+83.3*aE,ax=[];
    for(let aE=0x0;
    aE<0x7;
    aE++){
    let aF=c(ao,"ngay-qua",aw(aE),0xe9,83.3,0x24),aG=c(ao,"ngay-nay",aw(aE),0xe9,83.3,0x24),aH=d(ao,ap["week"][aE],"mhd-ngoc mhd-giua",aw(aE)+0xa,237.5,63.3,0x1b),aI=c(ao,"dau",aw(aE)+41.65-0xb,0x116,0x16,0x13),aJ=c(ao,'x',aw(aE)+41.65-0x9,0x116,0x12,0x12);
      ax["push"]({
      'qua':aF,'nay':aG,'nhanThu':aH,'dau':aI,'xx':aJ
      }
      );
      
    }
    let ay=it["map"](aK=>{
    let aL=n("div","mhd-moc");
      o(aL,{
      'x':aK,'y':0x145,'w':144.5,'h':0xbf
      }
      ),ao["append"](aL);
      let aM=n("div","mk-abs");
      ao["append"](aM),d(ao,ap["chestNeed"],"mhd-vang mhd-giua",aK+0xc,0x192,0x78,0x1b);
      let aN=d(ao,'',"mhd-so mhd-so-vua mhd-vang mhd-giua",aK+0x16,0x1ac,0x64,0x1b),aO=j({
      'chu':ap["chest"],'kieu':"nho-vang",'x':aK+0xa,'y':0x1d2,'w':124.5,'h':0x28,'tat':!0x0,'vao':ao
      }
      ),aP=c(ao,"tick-lon",aK+0x36,0x1d2,0x24,0x24);
      return{
      'nen':aL,'slot':aM,'so':aN,'btn':aO,'dau':aP,'x':aK
      }
      ;
      
    }
    );
    ay["forEach"]((aK,aL)=>aK["btn"]["addEventListener"]("click",()=>a4(K["ChestClaim"],aM=>aM['u8'](aL+0x1)))),d(ao,ap["rewardTitle"],"mhd-ngoc mhd-giua",0x317,0x213,0xd5);
    let az=d(ao,'',"mhd-mota-dai",0x25b,0x236,0x24d,0x64);
    ap["rewardNote"]["forEach"](aK=>az["append"](H("div",'',aK)));
    let aA=e({
    'x':0x58,'y':0x10e,'w':0x1e5,'h':0x163,'vao':ao
    }
    );
    aA['el']["classList"]["add"]("mhd-cuon-phai");
    function aB(aK){
    aA["noi"]["textContent"]='',aK["forEach"](aL=>{
      let aM=aL["done"]>=aL["max"],aN=t(H("div","mhd-nv"+(aM?" is-xong":'')),0x1c2,0x28,{
        'y':0x4
        }
        );
        aN["append"](H("span","mhd-nv-ten mhd-cat",aL["name"]),H("span","mhd-nv-so",aL["done"]+'/'+aL["max"]),H("span","mhd-nv-diem",String(aL["score"])),H('i',"mhd-nv-tick")),aL["tip"]&&(aN["dataset"]["vlTap"]='1',aN["addEventListener"]("click",()=>k({
        'neo':aN,'w':0x1e9,'dong':[{
          'chu':aL["tip"],'kieu':"mo-ta"
          }
          ]
        }
        ))),aA["noi"]["append"](aN);
        
      }
      ),aA["capNhat"]();
      
    }
    function aC(){
    return(new Date(Date["now"]()+a8+0x7*0x36ee80)["getUTCDay"]()+0x6)%0x7;
      
    }
    function aD(){
    let aK=a5&&a5["active"];
      if(!aK)return;
      aq["answered"](),ar['el']["classList"]["toggle"]("mhd-xam-anh",!aK["vip"]),as["textContent"]=String(aK["score"]),au["datSang"](Math["round"](0xa*Math["min"](aK["max"]>0x0?aK["score"]/aK["max"]:0x0,0x1))),av["datChu"](aK["checked"]?ap["checked"]:ap["check"]),av["datTat"](aK["checked"]);
      let aL=aC();
      ax["forEach"]((aM,aN)=>{
      let aO=(aK["week"]&0x1<<aN)!==0x0,aP=!aO&&aN<aL;
        aM["qua"]["classList"]["toggle"]("hidden",!aP),aM["nay"]["classList"]["toggle"]("hidden",aN!==aL),aM["nhanThu"]["classList"]["toggle"]("mhd-do-thu",aN===aL),aM["nhanThu"]["classList"]["toggle"]("mhd-toi",aP),aM["dau"]["classList"]["toggle"]("hidden",!aO),aM['xx']["classList"]["toggle"]("hidden",!aP);
        
      }
      ),aK["chests"]["forEach"]((aM,aN)=>{
      let aO=ay[aN];
        aO&&(aO["nen"]["className"]="mhd-moc "+(aM["state"]===M?"is-xong":aM["state"]===L?"is-nhan":"is-chua"),aO["slot"]["textContent"]='',f(aO["slot"],aM["reward"],aO['x']+0x2a,0x14f),aO['so']["textContent"]=String(aM["need"]),aO["btn"]["classList"]["toggle"]("hidden",aM["state"]===M),aO["btn"]["datTat"](aM["state"]!==L),aO["dau"]["classList"]["toggle"]("hidden",aM["state"]!==M));
        
      }
      ),aB(aK["tasks"]);
      
    }
    return{
    've':aD,'hien':()=>{
      aq["ask"](),a4(K["ActiveInfo"]);
        
      }
      ,'tick':()=>{
      aq["due"]()&&a4(K["ActiveInfo"]);
        
      }
      
    }
    ;
    
  }
  