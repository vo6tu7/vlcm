function tt(a0){
let {
  pane:a1,tab:a2,now:a3
  }
  =a0,a4=0x1,a5=0x1,a6=[],a7=0x0,a8=-0x1,a9=!0x1,aa=0x1,ab=new G(a3),ac=n("div","mk-abs");
  a1["append"](ac);
  let ad=(ay,az,aA)=>{
  let aB=q(t(o(n("button","mhd-mui "+ay),{
    'x':az,'y':0x27f,'w':17.5,'h':0x23
    }
    ),17.5,0x23));
    return aB["type"]="button",aB["addEventListener"]("click",aA),a1["append"](aB),aB;
    
  }
  ,ae=ad("mhd-mui--trai",0x1ab,()=>ak(-0x1)),af=ad("mhd-mui--phai",554.5,()=>ak(0x1));
  c(a1,"trang-o",459.5,641.5,0x50,0x1e);
  let ag=d(a1,"1/1","mhd-so mhd-vang mhd-giua",459.5,0x286,0x50,0x16);
  c(a1,"goi-y",0x289,0x284,0x107,0x1b),d(a1,an["hint"],"mhd-xanh mhd-giua mhd-nho",0x289,0x284,0x107,0x1b)["style"]["fontSize"]="15px",c(a1,"thong-tin",0x39d,0x89,0x112,0x21a),d(a1,an["head"],"mhd-vang mhd-giua",0x3b0,0x9b,0xec,0x1b);
  let ah=d(a1,'',"mhd-vang mhd-giua mhd-cat",0x3b0,0x12f,0xec,0x1b),ai=[an["time"],an["type"],an["cond"]]["map"]((ay,az)=>(d(a1,ay,"mhd-nhan",0x3aa,0xc5+0x20*az,0x58,0x1b),d(a1,'',"mhd-gt",0x404,0xc5+0x20*az-0x2,0xa8,0x20))),aj=e({
  'x':0x3aa,'y':0x156,'w':0x106,'h':0x14c,'vao':a1
  }
  );
  aj["noi"]["classList"]["add"]("mhd-mota");
  function ak(ay){
  let az=a4+ay;
    az>=0x1&&az<=a5&&al(az);
    
  }
  function al(ay){
  aa=ay,ab["ask"](),a0["socket"]["send"](P["List"],az=>az['u8'](a2)["u16"](ay));
    
  }
  function am(ay,az){
  a4=ay,a5=az,ag["textContent"]=ay+'/'+az,ae["disabled"]=ay<=0x1,af["disabled"]=ay>=az;
    
  }
  am(0x1,0x1);
  function ao(ay){
  return!ay||ay["countdown"]===0x0?0x0:Math["max"](0x0,Math["abs"](ay["countdown"])-Math["floor"]((a3()-a7)/0x3e8));
    
  }
  function ap(ay){
  ah["textContent"]=ay?ay["name"]:'';
    let az=ay?[ay["time"],ay["type"],ay["cond"]]:['','',''];
    ai["forEach"]((aA,aB)=>{
    aA["textContent"]=az[aB];
      
    }
    ),aj["noi"]["textContent"]=ay?ay["text"]:'',aj["capNhat"](),ax();
    
  }
  function aq(ay){
  a8=ay,ar["forEach"]((az,aA)=>az["classList"]["toggle"]("is-chon",aA===ay)),ap(a6[ay]||null);
    
  }
  let ar=[];
  function as(ay,az){
  let aA=o(n("div","mhd-mat"),{
    'x':0x3,'y':0x2,'w':v,'h':x
    }
    ),aB=(aC,aD,aE)=>{
    let aF=o(n("div",aC),{
      'x':aD,'y':aE
      }
      );
      return aA["append"](aF),aF;
      
    }
    ;
    if(Y(aB("mhd-mat-hinh",0x0,0x0),y(ay["activeId"]),{
    'id':A,'w':v,'h':x
    }
    ),az){
    let aC=aB("mhd-mat-moi",0x0,0x0);
      o(aC,{
      'w':v,'h':x
      }
      ),X(aC,z,A,{
      'mode':"tick"
      }
      )["then"](aD=>{
      aD&&o(aC,{
        'x':aD["box"]['x'],'y':aD["box"]['y'],'w':aD["box"]['w'],'h':aD["box"]['h']
        }
        );
        
      }
      );
      
    }
    return ay["hot"]&&!N(ay)&&Z(aB("mhd-mat-hot",0x1e,0x28),u["cardHot"][0x0],u["cardHot"][0x1]),ay["open"]||Z(aB("mhd-mat-dong",0x0,0x0),u["cardClosed"][0x0],u["cardClosed"][0x1]),aA;
    
  }
  function au(ay,az,aA){
  let aB=ay["counted"]&&ay["done"]===ay["max"],aC=o(n("div","mhd-the"),{
    'x':et[az%0x3],'y':at[Math["floor"](az/0x3)],'w':0x107,'h':0x9b
    }
    );
    return c(aC,"the",0x0,0x0,0x107,0x9b)["classList"]["add"]("mhd-the-khung"),aC["append"](as(ay,aA)),c(aC,"the-xong",0x0,0x0,0x107,0x9b)["classList"]["add"]("mhd-the-xong"),c(aC,"the-chon",0x0,0x0,0x107,0x9b)["classList"]["add"]("mhd-the-chon"),aC["classList"]["toggle"]("is-xong",aB),c(aC,"ngay",0x4,0xd,0xff,0x1b),d(aC,ay["name"],"mhd-vang-gd mhd-cat",0xe,0xd,0xc4,0x1b),ay["counted"]&&d(aC,ay["done"]+'/'+ay["max"],"mhd-so mhd-trang",0xcd,15.5,0x36,0x16),ay["open"]&&ay["awards"]["forEach"]((aD,aE)=>{
    nt[aD]&&c(aC,nt[aD],-0x9,0x76-0x19*aE,115.5,0x1b);
      
    }
    ),N(ay)&&d(aC,'',"mhd-giua",0x0,0x49,0x107,0x28)["append"](p(an["doing"],"hd-doing")),ay["open"]&&ay["btn"]&&aC["append"](j({
    'chu':aB?an["done"]:an['go'],'kieu':"nho-vang",'x':0x9f,'y':0x67,'w':0x5b,'h':0x28,'tat':aB,'onBam':()=>av(ay)
    }
    )),aC["dataset"]["vlTap"]='1',aC["addEventListener"]("click",()=>{
    ay["open"]&&aq(az);
      
    }
    ),aC;
    
  }
  function av(ay){
  let az=F(ay);
    az&&(az["kind"]==="npc"?a0["bus"]["emit"]("travel:to",{
    'sceneId':az["sceneId"],'tx':az['tx'],'ty':az['ty'],'npcId':az["npcId"]
    }
    ):a0["bus"]["emit"]("activity:panel",{
    'panel':az["panel"],'handled':!0x1
    }
    ),a0["dong"]());
    
  }
  function aw(ay){
  if(!ay||ay["tab"]!==a2)return;
    a6=ay["rows"],a7=a3(),ab["answered"](),a9=!0x1,am(ay["page"],Math["max"](ay["pages"],0x1));
    let az=a6["reduce"]((aA,aB,aC)=>aB["open"]&&aB["isNew"]?aC:aA,-0x1);
    ar=a6["map"]((aA,aB)=>au(aA,aB,aB===az)),ac["textContent"]='',ac["append"](...ar),a6["length"]>0x0&&a6[0x0]["open"]?aq(0x0):(a8=-0x1,ap(null));
    
  }
  function ax(){
  ab["due"]()&&a0["socket"]["send"](P["List"],az=>az['u8'](a2)["u16"](aa));
    let ay=a8>=0x0?a6[a8]:null;
    ay&&ay["countdown"]!==0x0&&(ai[0x0]["textContent"]=ay["time"]+'\x20('+O(ao(ay))+')'),!a9&&a6["some"](az=>az["countdown"]!==0x0&&ao(az)===0x0)&&(a9=!0x0,al(a4));
    
  }
  return{
  'nap':aw,'tick':ax,'hien':()=>al(a4)
  }
  ;
  
}
var sn=[{
'key':"daily",'chu':"Hoạt động (ngày)",'tab':R
}
,{
'key':"instance",'chu':"Phó bản",'tab':S
}
,{
'key':'pk','chu':"PK nhiệt huyết",'tab':T
}
,{
'key':"active",'chu':"Năng động"
}
,{
'key':"boss",'chu':"Thông tin BOSS"
}
,{
'key':"online",'chu':"Phần thưởng đăng nhập và online",'dai':!0x0
}
],ot={
'nd':{
  'today':"Năng động hôm nay",'check':"Nhận",'checked':"Đã nhận",'hint':"Mỗi ngày báo danh, nhận được Tpoint khóa!",'name':"Tên",'grade':"Tiến độ",'once':"Năng động 1 lần",'update':"Cập nhật 0h mỗi tối!",'chestNeed':"Năng động cần",'chest':"Nhận",'chestDone':"Đã nhận",'rewardTitle':"Phần thưởng báo danh mỗi ngày",'rewardNote':["Mỗi ngày báo danh, mỗi thứ Hai nhận phần thưởng","Báo danh càng nhiều, phần thưởng càng lớn.","Đảm bảo trong túi bạn có hơn 1 ô trống, nếu không sẽ không thể nhận thưởng được!"],'week':["Thứ 2","Thứ 3","Thứ 4","Thứ 5","Thứ 6","Thứ 7","Chủ Nhật"]
  }
  ,'ol':{
  'dayTitle':"Phần thưởng online hôm nay",'loginTitle':"Phần thưởng đăng nhập liên tiếp",'tier':a0=>"Hôm nay lên mạng "+a0+" phút",'progress':"Tiến độ",'login':a0=>"Tuần này đăng nhập "+a0+" ngày",'auto':"【Đã tự động phát thưởng】",'left':a0=>"【Thời gian còn: "+a0+" giây】",'claim':"Nhận",'claimed':"Đã nhận thưởng",'weekOnline':"Tuần này đã online",'days':a0=>a0+" ngày",'dayNote':["Nhận thưởng online ngày:","Khi online đủ thời gian quy định phần thưởng sẽ tự động đưa vào túi, hãy sắp xếp để túi còn chỗ trống."],'weekNote':["Nhận thưởng online tuần:","0:00 thứ 2 mỗi tuần sẽ tính lại;
     Nếu có 1 ngày bị gián đoạn, tích lũy cũng sẽ được tính lại!"],'pending':"Quà chưa nhận:"
  }
  
}
,it=[0x251,0x2eb,0x385,0x421],Dn=[[0x59,0xbd],[0x13f,0xbd],[0x59,0x1b2],[0x13f,0x1b2]],In=[0xbc,0x116,0x170];
function It(a0){
let {
  socket:a1,bus:a2
  }
  =a0;
  a0["addStyle"]("css/m/hoat-dong.css");
  let a3=()=>performance["now"](),a4=(ao,ap)=>a1["send"](ao,ap),a5=null,a6={
  
  }
  ,a7={
  
  }
  ,a8=0x0,a9=null,aa=null,ab=0x0,ac=-0x1,ad=[],ae=null,af=null;
  a2['on']("self:info",ao=>{
  let ap=a0["game"]&&a0["game"]["self"]?a0["game"]["self"]["serverTime"]:0x0;
    ao&&ap>0x0&&(a8=ap-Date["now"]());
    
  }
  );
  