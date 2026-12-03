// Activity & World Boss System ("Hoạt động" / "Thông tin BOSS")
// Protocol:
// C.BossInfo (950): [] -> S.Boss (970): [str(next), i32(secs), u8(count), ...bosses]
// C.List (951): [u8(tab), u16(page)] -> S.List (971): [u8(tab), u16(page), u16(pages), u8(count), ...rows]
// S.Dots (973): [u8(dots)]

// Awards ribbon mapping (client nt mapping in chunk-2G7YCRAA / m-hoat-dong):
// 1 = EXP ("r-exp")
// 2 = Đồng ("r-dong")
// 3 = Chân Khí ("r-chan-khi")
// 4 = Chân ("r-chan")
// 5 = Trang Bị ("r-trang-bi")

const DAILY_ACTIVITIES = [
  {
    id: 1,
    activeId: 1,
    name: 'Thời gian x2 kinh nghiệm ngày',
    time: '1 giờ',
    type: 'Hằng ngày',
    cond: 'Không',
    text: 'Thời gian hoạt động x2 kinh nghiệm: [12:00-13:00], [19:00-20:00] mỗi ngày, và [10:00-20:00] thứ 7 và chủ nhật mỗi tuần. Trong hoạt động đánh quái nhận được x2 kinh nghiệm, ngồi thiền nhận x2 chân khí. Có Thẻ VIP Tuần có thể nhận x3. Có Thẻ VIP Tuần lại dùng thuốc x2 thì nhận x4. Thời gian luyện cấp không nhiều, đừng bỏ lỡ cơ hội nhận đôi kinh nghiệm này.',
    counted: false,
    done: 0,
    max: 0,
    awards: [3, 1], // Chân Khí, EXP
    btn: false,
    btnType: 0,
    npcId: 0,
    sceneId: 0,
    x: 0,
    y: 0,
    hot: false,
    open: true,
    isNew: false,
    countdown: 11483 // Live countdown in seconds
  },
  {
    id: 2,
    activeId: 2,
    name: 'Thợ Săn Chuột',
    time: 'Cả ngày',
    type: 'Hằng ngày',
    cond: 'Cá nhân',
    text: 'Trong thời gian hoạt động, người chơi tiêu diệt chuột cống ở các thành thị để nhận lượng lớn đồng khóa.',
    counted: false,
    done: 0,
    max: 0,
    awards: [2], // Đồng
    btn: false,
    btnType: 0,
    npcId: 0,
    sceneId: 0,
    x: 0,
    y: 0,
    hot: true, // triggers "Đang thực hiện" banner
    open: true,
    isNew: false,
    countdown: 0
  },
  {
    id: 3,
    activeId: 3,
    name: 'BOSS đột kích',
    time: 'Cả ngày',
    type: 'Hằng ngày',
    cond: 'Cá nhân hoặc tổ đội',
    text: 'Tiêu diệt BOSS đột kích xuất hiện ngẫu nhiên trên các bản đồ để đoạt bảo rương quý giá và nhận lượng lớn kinh nghiệm, chân khí.',
    counted: false,
    done: 0,
    max: 0,
    awards: [3, 1], // Chân Khí, EXP
    btn: false,
    btnType: 0,
    npcId: 0,
    sceneId: 0,
    x: 0,
    y: 0,
    hot: true, // triggers "Đang thực hiện" banner
    open: true,
    isNew: false,
    countdown: 0
  },
  {
    id: 4,
    activeId: 4,
    name: 'Sóc Báu',
    time: 'Cả ngày',
    type: 'Hằng ngày',
    cond: 'Cá nhân',
    text: 'Bắt Sóc Báu xuất hiện tại các bản đồ dã ngoại để nhận Chân Khí và Trang Bị quý hiếm.',
    counted: false,
    done: 0,
    max: 0,
    awards: [3, 5], // Chân Khí, Trang Bị
    btn: false,
    btnType: 0,
    npcId: 0,
    sceneId: 0,
    x: 0,
    y: 0,
    hot: true, // triggers "Đang thực hiện" banner
    open: true,
    isNew: false,
    countdown: 0
  },
  {
    id: 5,
    activeId: 5,
    name: 'Sóc Báu Tương Dương',
    time: 'Cả ngày',
    type: 'Hằng ngày',
    cond: 'Cá nhân',
    text: 'Bắt Sóc Báu xuất hiện tại thành Tương Dương để nhận phần thưởng Chân Khí và Trang Bị.',
    counted: false,
    done: 0,
    max: 0,
    awards: [3, 5], // Chân Khí, Trang Bị
    btn: false,
    btnType: 0,
    npcId: 0,
    sceneId: 0,
    x: 0,
    y: 0,
    hot: true, // triggers "Đang thực hiện" banner
    open: true,
    isNew: false,
    countdown: 0
  },
  {
    id: 6,
    activeId: 6,
    name: 'Tuần hoàn ngày',
    time: 'Cả ngày',
    type: 'Hằng ngày',
    cond: 'Cá nhân',
    text: 'Hoàn thành chuỗi 20 nhiệm vụ tuần hoàn mỗi ngày để nhận lượng lớn Kinh Nghiệm, Đồng và Chân Khí.',
    counted: true,
    done: 0,
    max: 20,
    awards: [3, 2, 1], // Chân Khí, Đồng, EXP
    btn: true,
    btnType: 1,
    npcId: 1656,
    sceneId: 20002,
    x: 52,
    y: 70,
    hot: false,
    open: true,
    isNew: false,
    countdown: 0
  }
];

const INSTANCE_ACTIVITIES = [
  {
    id: 101,
    activeId: 8,
    name: 'Khu Liên Trảm',
    time: 'Cả ngày',
    type: 'Hằng ngày',
    cond: 'Cá nhân hoặc tổ đội',
    text: 'Tổng cộng 1200 đợt luyện liên trảm và 8 đợt luyện với BOSS, [kinh nghiệm nhiều, giúp thăng cấp nhanh. [Cách thức]: Sau khi đánh bại quái nhỏ trong phó bản sẽ tích lũy được trạng thái liên trảm, tăng sát thương. Không nên đánh BOSS trước.',
    counted: true,
    instanceId: 1,
    done: 0,
    max: 1,
    awards: [1], // EXP
    btn: true,
    btnType: 1,
    sceneId: 20002,
    x: 59,
    y: 67,
    npcId: 1656,
    hot: false,
    open: true,
    isNew: false,
    countdown: 0
  },
  {
    id: 102,
    activeId: 9,
    name: 'Tháp Thiên Quan',
    time: 'Cả ngày',
    type: 'Hằng ngày',
    cond: 'Cá nhân hoặc tổ đội',
    text: 'Vượt qua các tầng Tháp Thiên Quan để thử thách bản lĩnh võ học, nhận nhiều Đồng và Kinh Nghiệm.',
    counted: true,
    instanceId: 2,
    done: 0,
    max: 1,
    awards: [2, 1], // Đồng, EXP
    btn: true,
    btnType: 1,
    sceneId: 20002,
    x: 59,
    y: 67,
    npcId: 1656,
    hot: false,
    open: true,
    isNew: false,
    countdown: 0
  },
  {
    id: 103,
    activeId: 10,
    name: 'Doanh Trại',
    time: 'Cả ngày',
    type: 'Hằng ngày',
    cond: 'Cá nhân hoặc tổ đội',
    text: 'Đột kích Doanh Trại quân địch, tiêu diệt thống lĩnh để nhận Đồng và Kinh Nghiệm.',
    counted: true,
    instanceId: 3,
    done: 0,
    max: 1,
    awards: [2, 1], // Đồng, EXP
    btn: true,
    btnType: 1,
    sceneId: 20002,
    x: 59,
    y: 67,
    npcId: 1656,
    hot: false,
    open: true,
    isNew: false,
    countdown: 0
  },
  {
    id: 104,
    activeId: 11,
    name: 'Phó Bản Phu Tử Trận',
    time: 'Cả ngày',
    type: 'Hằng ngày',
    cond: 'Cá nhân hoặc tổ đội',
    text: 'Phá giải Phu Tử Trận đầy mưu lược, thử thách trí tuệ và võ công.',
    counted: true,
    instanceId: 4,
    done: 0,
    max: 1,
    awards: [2, 1], // Đồng, EXP
    btn: true,
    btnType: 1,
    sceneId: 20002,
    x: 59,
    y: 67,
    npcId: 1656,
    hot: false,
    open: true,
    isNew: false,
    countdown: 0
  },
  {
    id: 105,
    activeId: 12,
    name: 'Phó Bản Lưỡng Nghi',
    time: 'Cả ngày',
    type: 'Hằng ngày',
    cond: 'Cá nhân hoặc tổ đội',
    text: 'Phó bản âm dương Lưỡng Nghi, tương sinh tương khắc, rèn luyện thân pháp và nội lực.',
    counted: true,
    instanceId: 5,
    done: 0,
    max: 1,
    awards: [2, 1], // Đồng, EXP
    btn: true,
    btnType: 1,
    sceneId: 20002,
    x: 59,
    y: 67,
    npcId: 1656,
    hot: false,
    open: true,
    isNew: false,
    countdown: 0
  },
  {
    id: 106,
    activeId: 13,
    name: 'Phó Bản Mê Cung Trận',
    time: 'Cả ngày',
    type: 'Hằng ngày',
    cond: 'Cá nhân hoặc tổ đội',
    text: 'Mê Cung Trận hiểm trở với vô số cạm bẫy và quái vật hung hãn, phần thưởng phong phú.',
    counted: true,
    instanceId: 6,
    done: 0,
    max: 1,
    awards: [2, 1], // Đồng, EXP
    btn: true,
    btnType: 1,
    sceneId: 20002,
    x: 59,
    y: 67,
    npcId: 1656,
    hot: false,
    open: true,
    isNew: false,
    countdown: 0
  }
];

const PK_ACTIVITIES = [
  {
    id: 201,
    activeId: 14,
    name: 'Vô Địch Luận Kiếm Liên Server',
    time: '21:00-22:00',
    type: 'PVP Liên Server',
    cond: 'Cấp 60, thú cưỡi Sư Tử',
    text: '21:00-22:00 thứ 2, 5 hàng tuần mở Hoa Sơn Luận Kiếm, cao thủ các máy chủ cùng tranh tài tại Luận Kiếm Đài. Điều kiện: Cấp 60 trở lên, có thú cưỡi từ Sư Tử trở lên, đến NPC Ngự Sử ở Tương Dương để vào Luận Kiếm Đài. Quy tắc: Trong Luận Kiếm Đài mỗi giây nhận kinh nghiệm theo vùng đang đứng (x10, x20, x30); rút được Hiên Viên Kiếm sẽ tăng chỉ số và hệ số kinh nghiệm cho bản thân, bang chủ cầm kiếm thì cả bang cũng được hưởng.',
    counted: false,
    done: 0,
    max: 0,
    awards: [1], // EXP
    btn: true,
    btnType: 1,
    npcId: 1680,
    sceneId: 20002,
    x: 48,
    y: 52,
    hot: false,
    open: true,
    isNew: false,
    countdown: 18670
  },
  {
    id: 202,
    activeId: 15,
    name: 'Đấu Trường 3vs3',
    time: 'Cả ngày',
    type: 'Đấu trường',
    cond: 'Tổ đội 3 người',
    text: 'Lập tổ đội 3 người thi đấu đối kháng công bằng, khẳng định sự phối hợp ăn ý giữa các cao thủ.',
    counted: false,
    done: 0,
    max: 0,
    awards: [1], // EXP
    btn: true,
    btnType: 1,
    npcId: 1727,
    sceneId: 20002,
    x: 62,
    y: 78,
    hot: true, // triggers "Đang thực hiện" banner
    open: true,
    isNew: false,
    countdown: 0
  },
  {
    id: 203,
    activeId: 7,
    name: 'Cờ Bang Tranh Đoạt Chiến',
    time: '19:30-20:00',
    type: 'Bang hội',
    cond: 'Gia nhập Bang hội',
    text: 'Chiến tranh đoạt cờ lãnh địa giữa các bang hội diễn ra kịch tính, bang chiếm cờ nhận bổng lộc dồi dào.',
    counted: false,
    done: 0,
    max: 0,
    awards: [],
    btn: false,
    btnType: 0,
    npcId: 0,
    sceneId: 0,
    x: 0,
    y: 0,
    hot: false,
    open: true,
    isNew: false,
    countdown: 0
  },
  {
    id: 204,
    activeId: 16,
    name: 'Tương Dương Tranh Bá Chiến',
    time: '20:00-21:00',
    type: 'Công thành chiến',
    cond: 'Bang hội',
    text: 'Trận công thành vĩ đại tranh đoạt ngôi vị Thành Chủ Tương Dương và danh hiệu độc quyền xưng bá thiên hạ.',
    counted: false,
    done: 0,
    max: 0,
    awards: [],
    btn: true,
    btnType: 1,
    npcId: 2011,
    sceneId: 20002,
    x: 75,
    y: 80,
    hot: false,
    open: true,
    isNew: false,
    countdown: 0
  }
];

// Exact 15 World Bosses as displayed on official server
const WORLD_BOSSES = [
  {
    id: 1,
    name: 'Hoắc Đô',
    level: 20,
    model: 10019,
    map: 'Xích Đoạn',
    sceneId: 102,
    x: 100,
    y: 120,
    percent: 0,
    killer: '',
    killerId: 0,
    killerOnline: false,
    des: 'Võ công và tuyệt học giang hồ đạt đến tầng 20',
    skill: 'Xích Hỏa Thần Công'
  },
  {
    id: 2,
    name: 'Hồng Lăng Ba',
    level: 30,
    model: 10024,
    map: 'Ngưu Gia Thôn',
    sceneId: 101,
    x: 80,
    y: 90,
    percent: 0,
    killer: '',
    killerId: 0,
    killerOnline: false,
    des: 'Đệ tử Lý Mạc Sầu, thân pháp phiêu dật đạt đến tầng 30',
    skill: 'Xích Luyện Thần Chưởng'
  },
  {
    id: 3,
    name: 'Công Tôn Chỉ',
    level: 40,
    model: 10009,
    map: 'Bí Cảnh',
    sceneId: 103,
    x: 70,
    y: 85,
    percent: 0,
    killer: '',
    killerId: 0,
    killerOnline: false,
    des: 'Cốc chủ Tuyệt Tình Cốc võ công đạt tầng 40',
    skill: 'Bế Huyệt Công'
  },
  {
    id: 4,
    name: 'Tiêu Tương Tử',
    level: 40,
    model: 308,
    map: 'Phi Địa',
    sceneId: 104,
    x: 95,
    y: 110,
    percent: 0,
    killer: '',
    killerId: 0,
    killerOnline: false,
    des: 'Hộ pháp Mông Cổ tà công đạt tầng 40',
    skill: 'Khốc Tang Bổng'
  },
  {
    id: 5,
    name: 'Quách Phù',
    level: 45,
    model: 312,
    map: 'Đào Hoa U Cảnh',
    sceneId: 105,
    x: 60,
    y: 75,
    percent: 0,
    killer: '',
    killerId: 0,
    killerOnline: false,
    des: 'Ái nữ Quách Tĩnh kiếm pháp đạt tầng 45',
    skill: 'Việt Nữ Kiếm Pháp'
  },
  {
    id: 6,
    name: 'Nhện Chúa',
    level: 50,
    model: 307,
    map: 'Độc Quật',
    sceneId: 106,
    x: 50,
    y: 65,
    percent: 0,
    killer: '',
    killerId: 0,
    killerOnline: false,
    des: 'Độc vật ngàn năm kịch độc đạt tầng 50',
    skill: 'Thiên Cổ Phệ Hồn'
  },
  {
    id: 7,
    name: 'Phán Nhất Ông',
    level: 50,
    model: 309,
    map: 'Thủy Lao',
    sceneId: 107,
    x: 85,
    y: 95,
    percent: 0,
    killer: '',
    killerId: 0,
    killerOnline: false,
    des: 'Đại đệ tử Tuyệt Tình Cốc quyền thuật đạt tầng 50',
    skill: 'Đoạt Mệnh Phán Quan'
  },
  {
    id: 8,
    name: 'Tướng Mông Cổ',
    level: 60,
    model: 311,
    map: 'Soái Trướng',
    sceneId: 108,
    x: 110,
    y: 130,
    percent: 0,
    killer: '',
    killerId: 0,
    killerOnline: false,
    des: 'Đại tướng tiên phong sa trường đạt tầng 60',
    skill: 'Hoang Mạc Cuồng Sa'
  },
  {
    id: 9,
    name: 'Ni Ma Tinh',
    level: 70,
    model: 10010,
    map: 'Hang Thần Điêu',
    sceneId: 109,
    x: 75,
    y: 80,
    percent: 0,
    killer: '',
    killerId: 0,
    killerOnline: false,
    des: 'Cao thủ Thiên Trúc thần lực đạt tầng 70',
    skill: 'Toái Cốt Chùy'
  },
  {
    id: 10,
    name: 'Triệu Chí Kính',
    level: 80,
    model: 10025,
    map: 'Chung Nam Lâm',
    sceneId: 110,
    x: 90,
    y: 100,
    percent: 0,
    killer: '',
    killerId: 0,
    killerOnline: false,
    des: 'Đệ tử Toàn Chân phản đồ kiếm pháp đạt tầng 80',
    skill: 'Toàn Chân Kiếm Pháp'
  },
  {
    id: 11,
    name: 'Lực Sĩ Mông Cổ',
    level: 80,
    model: 310,
    map: 'Tịnh Địa',
    sceneId: 111,
    x: 65,
    y: 70,
    percent: 0,
    killer: '',
    killerId: 0,
    killerOnline: false,
    des: 'Đệ nhất dũng sĩ Mông Cổ đạt tầng 80',
    skill: 'Thiết Bố Sam'
  },
  {
    id: 12,
    name: 'Lý Mạc Sầu',
    level: 90,
    model: 305,
    map: 'Cổ Mộ Thất',
    sceneId: 112,
    x: 105,
    y: 115,
    percent: 0,
    killer: '',
    killerId: 0,
    killerOnline: false,
    des: 'Xích Luyện Tiên Tử độc môn đạt tầng 90',
    skill: 'Băng Phách Ngân Châm'
  },
  {
    id: 13,
    name: 'Bạch Hổ',
    level: 100,
    model: 188,
    map: 'Hang Tuyết Hổ',
    sceneId: 113,
    x: 120,
    y: 140,
    percent: 0,
    killer: '',
    killerId: 0,
    killerOnline: false,
    des: 'Linh thú thượng cổ uy chấn giang hồ đạt tầng 100',
    skill: 'Bạch Hổ Cuồng Nộ'
  },
  {
    id: 14,
    name: 'Kim Luân Pháp Vương',
    level: 100,
    model: 10026,
    map: 'Hoa Sơn Lâm',
    sceneId: 114,
    x: 130,
    y: 150,
    percent: 0,
    killer: '',
    killerId: 0,
    killerOnline: false,
    des: 'Quốc sư Mông Cổ Long Tượng Bát Nhã Công đạt tầng 100',
    skill: 'Ngũ Luân Phi Vũ'
  },
  {
    id: 15,
    name: 'Sơn Trang Thủ Hộ',
    level: 120,
    model: 777780,
    map: 'Viên Nguyệt 3',
    sceneId: 115,
    x: 140,
    y: 160,
    percent: 100, // Alive! Displays "(Đã hiện)"
    killer: '',
    killerId: 0,
    killerOnline: false,
    des: 'Thủ hộ tối cao Viên Nguyệt Sơn Trang võ công đạt tầng 120',
    skill: 'Viên Nguyệt Trảm'
  }
];

const PAGE_SIZE = 6;

module.exports = function createActivitySystem(deps = {}) {
  const { send = () => {}, notice = () => {}, instanceManager = null } = deps;

  function getListRows(tab, role) {
    let rows = [];
    if (tab === 1) {
      rows = DAILY_ACTIVITIES.map(a => {
        const copy = { ...a };
        if (copy.counted && role) {
          copy.done = role.dailyQuestsDone || 0;
        }
        return copy;
      });
    } else if (tab === 2) {
      rows = INSTANCE_ACTIVITIES.map(a => {
        const copy = { ...a };
        if (copy.instanceId && instanceManager && role) {
          const st = instanceManager.getRoleInstanceStatus?.(role.id, copy.instanceId);
          if (st) {
            copy.done = st.completedToday ? copy.max : 0;
          }
        }
        return copy;
      });
    } else if (tab === 3) {
      rows = PK_ACTIVITIES.map(a => ({ ...a }));
    }
    return rows;
  }

  function sendList(ws, tab, page) {
    const r = ws.role || {};
    const allRows = getListRows(tab, r);
    const totalPages = Math.max(1, Math.ceil(allRows.length / PAGE_SIZE));
    const p = Math.min(Math.max(1, page || 1), totalPages);
    const pageRows = allRows.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE);

    send(ws, 971, w => {
      w.u8(tab);
      w.u16(p);
      w.u16(totalPages);
      w.u8(pageRows.length);
      for (const row of pageRows) {
        w.i32(row.id);
        w.u8(row.activeId);
        w.str(row.name);
        w.str(row.time);
        w.str(row.type);
        w.str(row.cond);
        w.str(row.text);
        w.u8(row.counted ? 1 : 0);
        if (row.counted) {
          w.i32(row.done || 0);
          w.i32(row.max || 0);
        }
        w.u8(row.awards ? row.awards.length : 0);
        if (row.awards) {
          for (const a of row.awards) w.u8(a);
        }
        w.u8(row.btn ? 1 : 0);
        if (row.btn) {
          w.u8(row.btnType || 1);
          if (row.btnType === 2) {
            w.i32(row.panel || 0);
          } else {
            w.i32(row.npcId || 0);
          }
          w.i32(row.sceneId || 0);
          w.i16(row.x || 0);
          w.i16(row.y || 0);
        }
        w.u8(row.hot ? 1 : 0);
        w.u8(row.open ? 1 : 0);
        w.u8(row.isNew ? 1 : 0);
        w.i32(row.countdown || 0);
      }
    });
  }

  function sendBoss(ws) {
    // Next refresh time: Đợt sau: 17:30 (live countdown from secs)
    const now = new Date(Date.now() + 7 * 3600000);
    const nextHour = (now.getUTCHours() + 1) % 24;
    const nextStr = `${String(nextHour).padStart(2, '0')}:30`;
    const secsToNext = 3600 - (now.getUTCMinutes() * 60 + now.getUTCSeconds());

    send(ws, 970, w => {
      w.str(nextStr);
      w.i32(Math.max(60, secsToNext));
      w.u8(WORLD_BOSSES.length);
      for (const b of WORLD_BOSSES) {
        w.i32(b.id);
        w.str(b.name);
        w.u16(b.level);
        w.i32(b.model);
        w.str(b.map);
        w.i32(b.sceneId);
        w.i16(b.x);
        w.i16(b.y);
        w.u8(b.percent);
        w.str(b.killer || '');
        w.i32(b.killerId || 0);
        w.u8(b.killerOnline ? 1 : 0);
        w.str(b.des || '');
        w.str(b.skill || '');
      }
    });
  }

  function getX2Status(now = new Date()) {
    const vnTime = new Date(now.getTime() + 7 * 3600000);
    const day = vnTime.getUTCDay(); // 0 = Sunday, 6 = Saturday
    const isWeekend = (day === 0 || day === 6);
    const hour = vnTime.getUTCHours();
    const min = vnTime.getUTCMinutes();
    const sec = vnTime.getUTCSeconds();
    const currentSecs = hour * 3600 + min * 60 + sec;

    if (isWeekend) {
      const startSecs = 10 * 3600;
      const endSecs = 20 * 3600;
      if (currentSecs < startSecs) {
        return { state: 2, secs: startSecs - currentSecs, from: 10, to: 20 };
      } else if (currentSecs < endSecs) {
        return { state: 1, secs: endSecs - currentSecs, from: 10, to: 20 };
      } else {
        const nextFrom = (day === 6) ? 10 : 12;
        const nextTo = (day === 6) ? 20 : 13;
        const secsUntilMidnight = 86400 - currentSecs;
        return { state: 2, secs: secsUntilMidnight + nextFrom * 3600, from: nextFrom, to: nextTo };
      }
    } else {
      const w1Start = 12 * 3600;
      const w1End = 13 * 3600;
      const w2Start = 19 * 3600;
      const w2End = 20 * 3600;

      if (currentSecs < w1Start) {
        return { state: 2, secs: w1Start - currentSecs, from: 12, to: 13 };
      } else if (currentSecs < w1End) {
        return { state: 1, secs: w1End - currentSecs, from: 12, to: 13 };
      } else if (currentSecs < w2Start) {
        return { state: 2, secs: w2Start - currentSecs, from: 19, to: 20 };
      } else if (currentSecs < w2End) {
        return { state: 1, secs: w2End - currentSecs, from: 19, to: 20 };
      } else {
        const nextFrom = (day === 5) ? 10 : 12;
        const nextTo = (day === 5) ? 20 : 13;
        const secsUntilMidnight = 86400 - currentSecs;
        return { state: 2, secs: secsUntilMidnight + nextFrom * 3600, from: nextFrom, to: nextTo };
      }
    }
  }

  function sendX2(ws) {
    const { state, secs, from, to } = getX2Status();
    send(ws, 974, w => w.u8(state).i32(secs).u8(from).u8(to));
  }

  function sendEventBanner(ws, kind = 4, name = 'Sóc Báu ngoài bản đồ đã xuất hiện') {
    send(ws, 972, w => w.u8(kind).str(name));
  }

  function handle(ws, id, b) {
    if (id === 950) {
      sendBoss(ws);
      return true;
    }
    if (id === 951) {
      const tab = b[0] || 1;
      const page = b.length >= 3 ? b.readUInt16BE(1) : 1;
      sendList(ws, tab, page);
      return true;
    }
    return false;
  }

  function login(ws) {
    // Send clean notification dots on login
    send(ws, 973, w => w.u8(0));
    // Send live x2 EXP status and countdown banner (Packet 974)
    sendX2(ws);
    // Send active event toast banner (Packet 972 - Sóc Báu)
    sendEventBanner(ws, 4, 'Sóc Báu ngoài bản đồ đã xuất hiện');
  }

  return {
    handle,
    sendList,
    sendBoss,
    sendX2,
    sendEventBanner,
    getX2Status,
    login,
    DAILY_ACTIVITIES,
    INSTANCE_ACTIVITIES,
    PK_ACTIVITIES,
    WORLD_BOSSES
  };
};

module.exports.DAILY_ACTIVITIES = DAILY_ACTIVITIES;
module.exports.INSTANCE_ACTIVITIES = INSTANCE_ACTIVITIES;
module.exports.PK_ACTIVITIES = PK_ACTIVITIES;
module.exports.WORLD_BOSSES = WORLD_BOSSES;
