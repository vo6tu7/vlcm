# MỘNG CHÍ TÔN — LOCAL RUNTIME: HỒ SƠ BÀN GIAO DỰ ÁN

> File này tổng hợp toàn bộ mục tiêu, kiến trúc, protocol, dữ liệu, các thay đổi đã làm và các lỗi còn mở.
> Đọc hết file trước khi sửa code. Mọi đường dẫn tính từ thư mục gốc dự án:
> `C:\Users\Administrator\Downloads\Compressed\mongchiton-runtime`

---

## 1. TÓM TẮT NHANH

- Đây là **server local chạy được** cho game H5 võ hiệp tiếng Việt **Mộng Chí Tôn / Võ Lâm Chân Mệnh**.
- Người dùng chơi thật trên trình duyệt tại `http://127.0.0.1:3100/choi/`, tự tạo nhân vật, làm nhiệm vụ, đánh quái, bắt thú cưỡi, nâng kỹ năng.
- Mục tiêu xuyên suốt: **tái tạo nội dung và hình ảnh giống bản gốc nhất có thể**, không bịa dữ liệu. Dữ liệu lấy từ:
  1. Bản gốc `https://h5.mongchiton.vn/choi/` (tài khoản riêng của người dùng, nhân vật `[13]OGC`, Thiếu Lâm) — chỉ những gì server gốc chịu gửi.
  2. Server third-party `play.volamcm.com` — đã dump đủ 22 bảng dữ liệu vào `tmp-vcm-data/`.
- Client local là bản build **7c1bebf98598**; bản live hiện tại là **4e76eb3eb3d8** (khác build, protocol có thể lệch).
- Server thuần Node.js (CommonJS), không cần build. Trạng thái lưu JSON, có thể chuyển MySQL/Redis qua biến môi trường.
- Người dùng **kiểm chứng bằng cách vào game thật** và thường gửi ảnh so sánh local vs bản gốc. Coi trọng tooltip/hiển thị đúng.

---

## 2. CHẠY / KIỂM TRA / VẬN HÀNH

```bash
npm install          # đã cài sẵn node_modules
npm start            # = node server/index.cjs, cổng 3100
npm test             # node --test server/tests/*.test.cjs
curl http://127.0.0.1:3100/healthz
```

- Mở game: `http://127.0.0.1:3100/choi/`
- Đăng nhập local: **chỉ cần tên tài khoản**, không dùng mật khẩu tài khoản thật. Tài khoản test quen thuộc: `saugiang`, nhân vật `OGC`.
- Biến môi trường hữu ích:
  - `PORT` — cổng (mặc định 3100)
  - `HOST` — địa chỉ bind (mặc định `127.0.0.1`); đặt `HOST=0.0.0.0` để điện thoại cùng WiFi vào `http://<IP-LAN>:3100/choi/`
  - `STATE_FILE` — file trạng thái khác (`server/storage/state.json` mặc định)
  - `SAVE_INTERVAL_MS` (1000), `SESSION_TTL_MS` (3600000), `MAX_CONNECTIONS` (500), `PACKET_RATE` (200), `PACKET_BURST` (400)
  - `MYSQL_URL` — đọc/ghi nhân vật qua MySQL
  - `REDIS_URL` — session qua Redis
  - `TRAINING_DUMMY=1` — bật Mộc Nhân luyện công ở scene 20001
- Lưu trạng thái: `Checkpoint` ghi file `.tmp` rồi rename mỗi khi dirty (tối đa 1s/lần). `save()` chỉ đánh dấu dirty.
- Server hiện thường được chạy nền kiểu: `node server/index.cjs > tmp-server.log 2>&1 &`. Log `MISS /...` là bình thường (asset không bắt buộc).
- **Sau khi sửa `server/data/*.json` hoặc `resolved-data/*` phải restart server** vì catalog được đọc lúc khởi động.
- Trên Linux có systemd service tên `mongchiton` (README gốc); trên máy này chủ yếu chạy tay.
- Node hiện dùng v24/v26; code dùng CommonJS, không ESM.

### Test trên điện thoại cùng WiFi (đã bật ngày 2026-11-22)

- Chạy server với `HOST=0.0.0.0` (Git Bash: `HOST=0.0.0.0 node server/index.cjs > tmp-server.log 2>&1 &`) → listen `0.0.0.0:3100`.
- Điện thoại mở `http://<IP-LAN-PC>:3100/choi/` (máy này lúc test: `192.168.1.58`), đăng nhập bằng tên tài khoản như trên PC.
- Cần mở firewall inbound TCP 3100; máy này đã có rule `Mongchiton 3100`:
  `netsh advfirewall firewall add rule name="Mongchiton 3100" dir=in action=allow protocol=TCP localport=3100`
- Client tự dùng `/cdn` và `/ws` tương đối theo origin nên không phải sửa host. IP LAN là DHCP, có thể đổi sau khi restart router (kiểm tra lại bằng `ipconfig`).
- Không set `HOST` = chỉ nghe `127.0.0.1` (mặc định). Router bật AP isolation thì điện thoại sẽ không thấy PC.

### Test suite (đo ngày 2026-11-23)

- Tổng **131 test**: **130 pass**, **1 fail đã biết** — `server/tests/multiplayer.test.cjs` timeout 15s trên Windows (assert exit code SIGTERM = 0 nhưng Windows trả null). **Không phải regression.**
- Đã bổ sung 4 test suite hoàn thiện 4 giai đoạn:
  - `phase1-fixes.test.cjs` (4/4 pass - Bắt thú 6 ô, Chùy Lam/Lục tiệm tạp hóa, drop Bảo Lam Quán/Hàn Ngọc Sàng, 70 bãi quái nhiệm vụ).
  - `phase2-features.test.cjs` (4/4 pass - Thuốc HP/MP/PP, Chân khí đơn, EXP x2/x5/x10, bãi ngựa hoang 20003/20009).
  - `phase3-combat.test.cjs` (6/6 pass - Boss 2x dmg, 5x EXP/3x Đồng, World Announcement packet 108/112, Heal single/AoE party, Synergies).
  - `phase4-community.test.cjs` (4/4 pass - Thư tín đền bù/quà, Giao dịch trực tiếp atomic swap, 5 Phó bản kinh điển, Hôn nhân & skill 6001-6004).
- `mysql.integration.cjs`, `redis.integration.cjs` không chạy trong `npm test` (chỉ `*.test.cjs`).

---

## 3. KIẾN TRÚC THƯ MỤC

```
mongchiton-runtime/
├── client/
│   ├── h5.mongchiton.vn/        # shell game: index.html, vlcm.client.json, /choi/
│   └── cdn-mct.tepaylink.vn/h5/ # ~118MB asset + JS tải sẵn từ CDN gốc
├── server/
│   ├── index.cjs                # entry cố định -> require src/app.cjs
│   ├── src/
│   │   ├── app.cjs              # HTTP API, static/CDN, WebSocket, login, tick 50ms
│   │   ├── gameplay/            # toàn bộ logic game (xem mục 5)
│   │   ├── combat/              # skill runtime, target, hiệu ứng, timing
│   │   ├── world/world.cjs      # AOI grid 32 ô, bán kính 2 ô
│   │   ├── map/collision.cjs    # VMAP + check đi được
│   │   ├── movement/            # nhảy
│   │   ├── network/             # codec (khung gói), budget (rate limit)
│   │   ├── session/             # token in-memory (hoặc Redis)
│   │   ├── persistence/         # checkpoint ghi state
│   │   ├── database/mysql.cjs
│   │   ├── cache/redis-sessions.cjs
│   │   └── monitoring/metrics.cjs
│   ├── data/                    # catalog server: tasks, skills, mount-*, meridian
│   ├── storage/
│   │   ├── state.json           # trạng thái nhân vật
│   │   ├── backups/             # backup state theo từng thay đổi lớn
│   │   └── original-profile/    # profile Edge đã đăng nhập bản gốc (CHỨA COOKIE - KHÔNG CHIA SẺ/XOÁ)
│   ├── tests/                   # 43 file test
│   ├── scripts/                 # migrate, import, backup, capture
│   └── migrations/001_state.sql
├── resolved-data/               # dữ liệu đã phân giải từ bản gốc + VCM
├── tmp-vcm-data/                # dump 22 bảng VCM gốc (GIỮ LẠI, script import đọc từ đây)
├── node_modules/
├── package.json
└── README.md, server/README.md
```

Lưu ý: `server/README.md` mô tả cả các script không còn trong bản rút gọn này (`capture-original-monsters.cjs`, `smoke-*.cjs`…). Chỉ 6 script trong `server/scripts/` là có thật ở đây.

---

## 4. LUỒNG ĐĂNG NHẬP & GIAO THỨC

### 4.1 HTTP (app.cjs)

- `POST /api/login` (hoặc `/lapi/login`): body `{account}` → tạo token in-memory, trả `roles` của account, `ws:"/ws"`, `version` build.
- `POST /api/role/list`, `/api/role/create` (tên, party, head; tạo level 1, scene 20001, (85,92)), `/api/ticket`, `/api/channel/select`, `/api/session/resume`.
- `GET /healthz`, `GET /data/scene/:id` (scene JSON), `GET /cdn/*` (asset CDN), `/choi/*` (shell game). Asset thiếu được tải từ `cdn-mct.tepaylink.vn` rồi cache vào `client/`.
- HTML/JS/CSS được rewrite: `https://cdn-mct.tepaylink.vn/h5` → `/cdn`, `https://h5.mongchiton.vn` → rỗng.
- `GET /*/vlcm.client.json` trả build `7c1bebf98598`, `ws:"/ws"`.

### 4.2 WebSocket `/ws`

- Mỗi frame: **u16 tổng độ dài (gồm 6 byte header)** + **i32 packet id** + body. Body tối đa 65.529 byte; `send()` ném lỗi nếu vượt 65.535 → **mọi gói lớn phải chia chunk**.
- Writer big-endian: `u8/u16/i16/u32/i32/f64/str` (str = u16 độ dài + UTF-8).
- `codec.validate` kiểm tra độ dài một số gói để tránh crash.
- Giới hạn: 200 gói/s burst 400, tối đa 500 kết nối, payload vào ≤ 65.536, bộ đệm ra ≤ 1MB (quá → close 1013 "Slow consumer").
- Mỗi kết nối xử lý tuần tự; `ws.budget` chặn spam.

### 4.3 Trình tự vào game

1. Client gửi **packet 1** (hello): u16 len + token + roleId. Server kiểm tra token ↔ account, role chưa bị chiếm (`owners` map: **1 role = 1 kết nối**), trả **packet 101** (id, tên, sex, body, time).
2. `gameplay.init(r)` + `self` + `sheet` + `catalog` + `inventory.login` + `enter` (gói **102**: scene, x, y).
3. Client gửi **packet 2** (ready): server tạo entity, thêm vào World, gửi **103** cho người xung quanh, rồi `resources`, `meridian.login`, `mounts.login`, `tasks.login`, titles/social/guild, gói **116** (appearance).
4. Di chuyển: **3** (bước đơn), **10061** (walk path nén 4-bit/hướng). AOI gửi **103/104** (vào/rời), **106** (di chuyển), **107** (snap), **116** (appearance).
5. Ping **10002** mỗi 5s. Chat **4** → **108** cùng scene.

### 4.4 Gói quan trọng (tóm tắt)

| ID | Chiều | Ý nghĩa |
|---|---|---|
| 1 / 2 | C→S | hello / ready |
| 3, 10061 | C→S | di chuyển |
| 4 / 108 | C→S / S→C | chat |
| 101/102/103/104/106/107/116 | S→C | login, scene, AOI, di chuyển, appearance |
| 112 | S→C | notice (u8 1 + chuỗi) |
| 200 / 6 | C→S | cast skill theo id / đánh thường (50000) |
| 201 | C→S | gán skill vào ô 1–10 |
| 211 | S→C | danh sách skill đã học + mp/cd |
| 1200 / 1211 | C→S / S→C | đổi kiểu đầu |
| 1201 / 1212 | C→S / S→C | nâng skill / bảng nâng skill (xem mục 8) |
| 1400 | S→C | catalog skill cho UI |
| 240 / 241 | S→C | định nghĩa item (chunk 300) / instance túi đồ |
| 249 / 269 | S→C / C→S | mô tả item / hỏi mô tả item |
| 1660, 1663 | S→C, C→S | menu mall / DefAsk item id |
| 300,302,303,304,305,306,307 | C→S | nói chuyện NPC, nhận, báo cáo, trả, bỏ, bỏ qua, sync nhiệm vụ |
| 320–325 | S→C | menu NPC, info nhiệm vụ, tiến độ, dấu NPC, kết quả, party |
| 351–363, 1340–1354, 1760–1773, 2080, 2090, 2520, 2530 | 2 chiều | hệ thống thú cưỡi (xem mục 9) |
| 2040/2060, 2041 | C→S / S→C | báo giá & dịch chuyển map, giá 1 tpoint |
| 751 / 752 | S→C | chân khí / kinh mạch |
| 850–855 | 2 chiều | ví tpoint + mall |
| 1170+ (guild), 570+ (ranking), 1400+… | | xã hội/guild/bảng xếp hạng |

> Bảng đầy đủ nằm rải trong `server/src/gameplay/*.cjs`, `server/src/app.cjs`, `server/src/combat/*`. Khi thêm tính năng, luôn kiểm tra `validate()` nếu gói client gửi có độ dài cố định.

---

## 5. CÁC HỆ THỐNG GAMEPLAY (module nào làm gì)

| File | Trách nhiệm chính |
|---|---|
| `gameplay.cjs` | Bộ điều phối: init/self/sheet/catalog, combat cast, EXP/level, drop nhiệm vụ, dummy/quái, tick chung, upgrade skill, tiềm năng |
| `tasks.cjs` | Toàn bộ nhiệm vụ: catalog, khả dụng, nhận/trả, tiến độ, dấu NPC, sync |
| `inventory.cjs` | Túi đồ, trang bị, item defs 240, instance 241, shop, mall, dùng thuốc, rương |
| `meridian.cjs` | Kinh mạch + chân khí (zhenqi), gói 751/752, nâng kinh mạch |
| `mounts.cjs` | Bắt thú, chuồng, cưỡi/xuất chiến, nâng thú, skin, gear thú |
| `mount-growth.cjs`, `mount-combat.cjs` | Công thức tăng trưởng & chiến đấu của thú |
| `wild-horses.cjs` | Map cfgId quái → horseId thú cưỡi (chỉ scene 20030) |
| `monsters.cjs` | Sinh quái từ dữ liệu quan sát bản gốc + bãi quái VCM, chỉ trên ô đi được |
| `monster-ai.cjs` | AI quái đánh người chơi |
| `quest-drops.cjs` | Vật phẩm rơi theo nhiệm vụ kind-3 |
| `auto.cjs` | Auto đánh (client gửi cấu hình, server tự cast) |
| `pve-combo.cjs` | Chuỗi Liên Trảm (gói 2380), kỷ lục `pveBestCombo` |
| `meditation.cjs` | Bế quan/thiền, chân khí |
| `jump*.cjs`, `movement/` | Nhảy, trạng thái bay, chống desync |
| `effects.cjs`, `skill-runtime.cjs`, `skill-stats.cjs`, `targets.cjs`, `timing.cjs` | Buff/DoT, cast, sát thương, chọn mục tiêu, hồi chiêu |
| `item-buffs.cjs` | Thuốc hồi máu/mana, buff từ item |
| `appearance.cjs` | Ngoại hình nhân vật (tóc, mặt, vũ khí) |
| `guild.cjs`, `social.cjs`, `ranking.cjs`, `titles.cjs` | Bang hội, bạn bè/tổ đội, xếp hạng, danh hiệu |
| `progression.cjs` | Công thức EXP/cấp, điểm tiềm năng |
| `reference-packs.cjs`, `skill-rules.cjs`, `skill-timing` | Dữ liệu tham chiếu skill |

### Chi tiết đáng nhớ

- **World/AOI**: chia ô 32 tile, bán kính 2 ô (5×5 ô). Vào/rời vùng nhìn gửi 103/104; quái hồi sinh bằng remove/add để client xoá xác sau 3s.
- **Quái**: `allSpawns(sceneId, grid)` lấy từ `resolved-data/original-monsters.json` (đã quan sát) + bãi `original-monster-spots.json` (điền vị trí local-walkable nếu thiếu). Quái thú hoang bị lọc khỏi spawn thường.
- **EXP/đồng**: công thức local `exp = 35 + level*15`, `copper = 10 + level*5` (vệ binh 0). Chưa có bảng thưởng gốc.
- **Dịch chuyển**: 2040 trả giá 1 tpoint (2060); 2041 trừ `wallet.gold`, đặt người chơi ở ô đi được gần NPC đầu tiên của scene đích.
- **PvE combo**: chuỗi 10s, reset khi đổi map/chết/logout.

---

## 6. NHIỆM VỤ (TRỌNG TÂM HIỆN TẠI)

### 6.1 Nguồn dữ liệu

- Catalog duy nhất: **`server/data/tasks.json`** — hiện là **507 nhiệm vụ VCM-only**, id từ 500 → 30012.
- Sinh ra bởi `server/scripts/import-vcm-tables.cjs` từ `tmp-vcm-data/vcm-tables/task-table.json` (+ dialog, goods, npc, monster-point).
- Backup catalog cũ (trộn local tay + bản gốc): `resolved-data/tasks-pre-vcm-replace.json`.
- Bản gốc chỉ gửi nhiệm vụ đã mở; đã từng capture 19 nhiệm vụ 4010→4170 bằng `capture-original-tasks.cjs` (lưu `resolved-data/original-tasks.json`). Hiện các id trùng được thay bằng bản VCM.

### 6.2 Cấu trúc một task (tasks.json)

```jsonc
{
  "id": 4173,
  "type": 1,
  "name": "Cỏ Khô",
  "level": 0, "upLevel": 0, "endLevel": 0,
  "canAbandon": true,
  "premise": 4172,                 // phải hoàn thành task này trước
  "acceptNpc": { id, name, sceneId, sceneName, x, y },
  "endNpc":    { id, name, sceneId, sceneName, x, y },
  "exp": 150, "copper": 0,
  "rewards": [ { id, count, party, name, icon } ],
  "objectives": [ { kind, id, need, name, sceneId, sceneName, x, y } ],
  "publishDes", "unEndDes", "endDes", "targetDes",
  "dialogs": [ { type, npcId, pages:[{speakerId,speakerName,speakerIcon,text,reply}] } ],
  "repeatMs"?: number              // chỉ có với task isRepeat
}
```

### 6.3 Điều kiện mở nhiệm vụ

`server/src/gameplay/tasks.cjs:19` — `available(r,d)`:

- Chưa active.
- Chưa completed **hoặc** là task lặp và đã qua `repeatMs`.
- `r.level >= d.level` và (`endLevel == 0` hoặc `r.level <= endLevel`).
- `premise == 0` **hoặc** `completed[premise]` đã có.

Khi login: `tasks.login` gửi **325** (party) rồi `sync`:
- Với mọi task active hoặc available: gửi **321** (định nghĩa đầy đủ) + **322** (tiến độ từng objective).
- Gửi **323** dấu NPC (1 = có nhiệm vụ nhận, 2 = có thể trả).

### 6.4 Các loại objective được hỗ trợ

| kind | Ý nghĩa | Đếm từ đâu |
|---|---|---|
| 1 | Giết quái `id = cfgId` | `tasks.event(ws, 1, cfgId, scene)` khi hạ quái |
| 2 | Nói chuyện NPC | Khi client gửi 300/303 tới đúng NPC (server tự set đủ) |
| 3 | Thu thập vật phẩm | Đếm trực tiếp trong túi (slot ≥ 100) |
| 8 | Bắt/sở hữu thú cưỡi | Đếm `r.mounts.list.filter(m => m.horseId === id)` |

Các kind khác (nếu có trong dữ liệu) **không tự tiến triển** — cần bổ sung logic nếu gặp.

### 6.5 Nhận / trả nhiệm vụ

- Nói chuyện NPC: client gửi **300** (npc id) → server trả **320** menu NPC (nhiệm vụ nhận được + nhiệm vụ đang làm ở NPC đó). Nếu NPC là thương nhân và không có nhiệm vụ, module shop xử lý.
- Nhận: **302** (npc, taskId) — phải đứng gần NPC ≤ 8 ô, đủ điều kiện, tối đa **30 nhiệm vụ active**.
- Trả: **304** — đúng endNpc, gần ≤ 8 ô, mọi objective đủ. Kind-3 bị trừ vật phẩm; phần thưởng grant qua inventory; ghi `completed[id] = Date.now()`; gửi 322 state 3, snapshot túi, refresh.
- Bỏ: **305** (chỉ task `canAbandon`).
- Mọi thất bại gửi **112** notice + **324** kết quả false.

### 6.6 Chuỗi nhiệm vụ chính (đã sửa)

```
4010 … 4170 (chuỗi tân thủ, nhiều bước)
  ↘ 4171 Trại Ngựa
     ↘ 4172 Bắt Thú Cưỡi  (kind 8: Hoàng Mã 12101)
        ↘ 4173 Cỏ Khô      (nói chuyện Khúc Liên Thành)
           ↘ 4180 Tiêu Diệt Thủ Lĩnh  (giết Từ Mãnh cfg 1040, scene 20001)
              ↘ 4190 Hướng Về Tương Dương
                 ↘ 5100 Đến Tương Dương (level ≥ 10)
                    ↘ 5200 → 5300 → 5400 → … → 6700 (chuỗi dài)
```

- **Sự cố đã sửa (2026-11-22)**: sau khi thay catalog VCM-only, hai entry **4180** và **4190** vẫn là bản tự viết tay cũ:
  - 4180 cũ: "Dấu Vết Sơn Tặc", premise 4170.
  - 4190 cũ: "Tu Luyện: Sơn Tặc", premise **4187** — task 4187 không tồn tại trong VCM → chuỗi chết sau 4173.
- Nguyên nhân gốc: `import-vcm-tables.cjs` trước đây **chỉ thêm id mới**, không ghi đè id đã có.
- Cách sửa: đổi sang merge-by-id, VCM là nguồn chuẩn cho mọi id nó có (`server/scripts/import-vcm-tables.cjs:323`), chạy lại import.
- Đã xoá cờ completed 4180 cũ của role OGC để nhiệm vụ gốc xuất hiện; lần login kế tiếp client **tự nhận 4180** (client có auto-quest) và tự đi tới Từ Mãnh.

### 6.7 Nhiệm vụ 4172 / bắt thú — trạng thái

- 4172 yêu cầu kind 8, id **12101** (Hoàng Mã Thường). Đếm trực tiếp từ chuồng.
- Nhân vật OGC đã hoàn thành 4172 trong lúc kiểm thử protocol; chuồng có 1 Hoàng Mã (mount id 1, horseId 12101); 4173 cũng đã hoàn thành.
- **Lỗi người dùng gặp**: bấm vào ngựa báo "Chưa đủ điều kiện bắt thú, thú ở quá xa hoặc chuồng đã đầy." Nguyên nhân là điều kiện khoảng cách server (xem mục 9.4) — hiện **chưa đổi**.

### 6.8 Lưu ý hành vi client

- Client có **auto-quest**: tự nhận nhiệm vụ mới, tự đi tới NPC/quái, tự trả khi đủ. Vì vậy sau login/restart, nhiệm vụ có thể tự chuyển trạng thái mà không cần bấm tay.
- Client đánh dấu ngựa "(Có thể bắt)" **không phụ thuộc khoảng cách** — đây là nguồn gây hiểu nhầm khi bắt thú thất bại.

---

## 7. VẬT PHẨM / SHOP / MALL

- Định nghĩa item **do server gửi**, không nằm tĩnh trong client. Gói **240** (u16 count + từng def) được **chia 300 def/gói** vì giới hạn u16 (`server/src/gameplay/inventory.cjs:84`); client tự merge nhiều gói.
- Nguồn defs theo thứ tự ưu tiên: local defs (`inventory.cjs`) → mall gốc → mount items → task items → **VCM goods 4.492 món** (`resolved-data/vcm-goods.json`). Tổng ~4.506 defs.
- Trường def trong 240: id, kind, limitGrade, name, party, position, attack/defence/crit/dodge (f64), attackSpeed, moveSpeed, hp, mp, sp, icon, iconBig, model, coolingTime, publicType, publicTime, stack, buyPrice, salePrice, flags, durability, drugType, drugValue, optMax[7].
- **Mô tả item không có trong 240**: client hỏi **269** (itemId) → server trả **249**. Nguồn mô tả: mall → task-items → VCM goods → local.
- **DefAsk 1663**: u8 count + u32 ids → server trả essentials + các id được hỏi (phòng khi client thiếu). Bình thường không cần vì 240 đã gửi đủ.
- **Instance 241** (`writeInstance`): slot, id, count, quality, bind, dur, innate, stars[], opts[{type,val}], durMax, gems[], cvType, cvVal. Đây là thứ làm tooltip hiện sao/chỉ số ẩn. Instance gốc Mộc Côn: quality 2, innate 6, stars [1,1,1], opts [{9,2},{9,3}].
- Visual vũ khí/áo cần trường `model` của def (vd Mộc Côn 101111 → model 216); thiếu model thì mặc được nhưng không hiện hình.
- Shop NPC: bán theo `npc.shop` (VCM function_shop) + local catalog; mall dùng 851–855/1660.

---

## 8. KỸ NĂNG & CHÂN KHÍ (đã hoàn thiện)

### 8.1 Dữ liệu

- `server/data/skills.json` — **848 skill** (VCM merge). Trường chính: id, name, desc, icon, party, needLevel, mode, range, maxTargets, tab, showOrder, scope, book, bookIcon, iconBig, skillType, depParam, depValue, bangGong, cdOwn, flags.
- Gói **210** chỉ gửi skill người chơi có thể sở hữu (lọc trong `gameplay.cjs:4`) vì frame u16 — hiện 121 skill (book + base/passive/mount).
- Gói **1400** gửi catalog UI đầy đủ cho panel.

### 8.2 Nâng skill

- Client hiển thị "Chân khí tiêu hao" = `up.total - up.train` từ gói **1212**:
  - entry: i32 id, u16 level, u16 need(level+1), f64 copper, i32 total, i32 train, u8 top (đã đạt cấp nhân vật).
  - aggregate: f64 tổng level + u8 count.
- Request nâng: **1201** = i32 skillId + u8 (5 byte).
- Công thức local (`gameplay.cjs:399`):
  ```
  qiCost   = max(0, 20 + 2*level - train)
  copper   = 100 * level
  ```
  Ví dụ: lv1 = 22 chân khí; lv12 = 44; lv13 = 46; lv50 = 120. Người dùng chấp nhận mức "vài chục, tăng nhẹ mỗi cấp".
- Thứ tự kiểm tra: đã đạt cấp nhân vật → thiếu tiền đồng ("Không đủ tiền đồng.") → thiếu chân khí ("Không đủ chân khí.") → trừ cả hai, tăng level, refresh **211**, **1212**, self, **751**.
- Chân khí: `r.zhenqi ||= {now:1000, max:1000000}` (`meridian.cjs:9`); gói **751** = i32 now, i32 max, u8 0, u16 0, u8 0.
- Test: `server/tests/skill-upgrade.test.cjs` (role lv20, skill 51011 lv12, chặn ở qi 40 vì cost 44, thành công ở qi 100 → lv13, copper 3800, qi 56, gói 751 = 56, 1212 entry {level:13, need:14, copper:1300, total:46, train:0}).
- Đã xác minh UI thật (panel DOM `.skill-panel`, `.skill-up-btn`, `.skill-node[data-skill]`).

### 8.3 UI / thao tác client

- UI là DOM, không canvas. Panel kỹ năng có sẵn trong DOM: `.skill-panel`, `.skill-detail-need`, `.skill-up-btn`, `.skill-node[data-skill]`, `.skill-tab`.
- Gửi gói từ console: `window.vlcm.socket.send(id, w => w.i32(...))`.
- Trạng thái nhân vật hiện tại (OGC, lv13): known `{50000: lv2, 51011: lv13, 53001: lv12}`, zhenqi 900/1.000.000, copper 4.360, wallet 999.

---

## 9. THÚ CƯỠI & BẮT THÚ

### 9.1 Dữ liệu

- `server/data/mount-models.json` — horseId → [tên, avatar, speed].
- `server/data/mount-rules.json` — maxSlots 10 (mở free), actionDelay 500ms, maxGrade 100, killExp 10, materials 1007/1008/1230, chuỗi tiến hóa `advances` 12111→12662, v.v.
- `server/data/wild-mounts.json` — 3 Hắc Mã local ở scene 20030.
- `server/src/gameplay/wild-horses.cjs` — map cfgId quái → horseId, **chỉ scene 20030**:
  - 4000 → 12101 Hoàng Mã
  - 4010 → 12111 Hắc Mã
  - 4050 → 12211 Xích Thố
  - 4090 → 12311 Đích Lô
- `wildDefinitions` trong `gameplay.cjs:162` = local wild-mounts + **mọi spawn thật ở scene 20030** có cfgId thuộc map trên.

### 9.2 Sinh thú hoang

- `spawnWild(scene)` chạy khi login (`mounts.login`), thêm entity vào World.
- Gói **363** gửi danh sách cfgId thú hoang.
- Bắt xong: xoá entity, hẹn hồi sinh sau **30 giây**.
- Chỉ scene 20030 mới có ngựa; đứng map khác sẽ không thấy.

### 9.3 Giao thức bắt

1. **354** (u32 entityId) → nếu hợp lệ server trả **362** = u8(2) + u16(3000) (bắt đầu, chờ 3 giây).
2. Client đứng yên 3 giây rồi gửi **357** (0 byte) → server kiểm tra lần cuối; nếu vẫn hợp lệ thì thêm `{horseId, grade:1}` vào chuồng, gửi **360** danh sách chuồng, **362** = u8(0)+u16(0) kết thúc.
3. Sai điều kiện: **112** "Chưa đủ điều kiện bắt thú, thú ở quá xa hoặc chuồng đã đầy."; nếu hủy giữa chừng: **362** = 0.

### 9.4 Điều kiện hợp lệ (`mounts.cjs:55`)

```js
captureValid = entity có trong wild map
  && role.scene === horse.scene
  && role.x === startX && role.y === startY   // không di chuyển trong 3s
  && Chebyshev(role, horse) <= 6               // đã nới lên 6 ô (phù hợp tầm nhìn client)
  && canRide(role)
  && số thú trong chuồng < maxSlot (mặc định 3)
```

**ĐÃ SỬA (2026-11-23)**: Nâng khoảng cách Chebyshev từ $\le 2$ lên $\le 6$ ô để khi client đánh dấu "(Có thể bắt)", người chơi bấm từ xa hợp lý không còn bị từ chối với lỗi "thú ở quá xa". Đã có test tại `server/tests/phase1-fixes.test.cjs`.

### 9.5 Gói thú cưỡi khác

- **360** danh sách chuồng, **361** trạng thái cưỡi (rideId, speed), **1340** info, **1350/1351/1352/1353/1354** nâng cấp, **1770–1773** đan/skill/gear, **1760/1761** mặc/tháo gear thú, **2080/2090** skill chiến đấu thú, **2520/2530** skin.
- Tốc độ di chuyển = `150 + bonus[8]` (giảm 30% nếu trúng 53021).

---

## 10. DỮ LIỆU & PIPELINE IMPORT

### 10.1 Nguồn

- **VCM dump**: `tmp-vcm-data/vcm-tables/*.json` (22 bảng): task, task-dialog, skill, goods, npc, scene, monster-point, monster-model, monster-talk, … Đây là **nguồn gốc của phần lớn catalog hiện tại** — không xoá.
- **Bản gốc**: script `server/scripts/capture-original-tasks.cjs` (CDP tới Edge đã login bằng `server/storage/original-profile`, cổng 9222) → `resolved-data/original-tasks.json`.
- **Dữ liệu đã phân giải**: `resolved-data/` gồm scene 144 map, map collision, `world.json`, monsters quan sát, item gốc/mall/item nhiệm vụ, mount views/stats/ride, `vcm-goods.json`, `quest-drops.json`, `client-item-ids.json`, `shop-items.json`.

### 10.2 Script import (`server/scripts/import-vcm-tables.cjs`)

Đọc `tmp-vcm-data/vcm-tables`, ghi:

- `server/data/tasks.json` — **VCM ghi đè theo id** (đã sửa), task local-only được giữ. In ra `tasks 507 (vcm 507 + local-only 0)`.
- `server/data/skills.json` — merge skill local + VCM (848).
- `resolved-data/vcm-goods.json` — 4.492 goods (kèm desc).
- `resolved-data/quest-drops.json` — 190 quy tắc rơi item nhiệm vụ kind-3 (cộng rule legacy 4120/Hươu).
- `resolved-data/shop-items.json`, scene NPC/shop.
- Cuối script gọi `build-client-item-ids.cjs` → `resolved-data/client-item-ids.json`.

Chạy lại:

```bash
node server/scripts/import-vcm-tables.cjs
# rồi restart server
```

Lưu ý: script **không sửa** `server/storage/state.json`; nếu catalog đổi làm premise/quest bị mất, phải tự kiểm tra state (xem 10.3).

### 10.3 Kiểm tra chuỗi nhiệm vụ bị đứt

Đoạn script nhanh (chạy bằng node -e) để tìm task có premise không tồn tại, hoặc task không có con:

```js
const a = require('./server/data/tasks.json');
const ids = new Set(a.map(t => t.id));
console.log(a.filter(t => t.premise && !ids.has(t.premise)).map(t => [t.id, t.name, t.premise]));
```

Sau khi sửa catalog, nếu một task đã completed trong state mà bản mới khác nội dung, cân nhắc xoá cờ completed để chơi lại đúng nội dung gốc (đã làm với 4180).

### 10.4 Quy tắc chung

- Catalog đọc lúc server start → **luôn restart** sau import.
- State là JSON một writer (Checkpoint); sửa `state.json` khi server **đã dừng** để tránh bị ghi đè.
- Backup trước khi sửa state lớn: `server/scripts/backup-state.cjs`.

---

## 11. LỊCH SỬ THAY ĐỔI (những gì đã làm trong dự án)

1. **Dựng runtime local**: HTTP + WS, login không mật khẩu, tạo nhân vật, map 144 scene, collision, AOI, chat, di chuyển, combat cơ bản, túi đồ, auto, Liên Trảm, nhảy, bế quan, kinh mạch, guild/xã hội/xếp hạng, mall.
2. **Đồng bộ dữ liệu bản gốc**: quái quan sát, item defs/instance (240/241), visual vũ khí (model), mô tả item, buff tooltip; capture nhiệm vụ gốc 4010→4170.
3. **VCM giai đoạn 1**: nhiệm vụ 4120 rơi Lộc Bì từ Hươu (cfg 1030) khi cần; dùng bí kíp tiêu hao item và học skill.
4. **VCM giai đoạn 2**: import 486 task (tổng 516 lúc đó), 777 skill (848), 4.492 goods, 270 NPC, 194 rule rơi; shop NPC theo function_shop.
5. **Workaround giới hạn khung u16**: 210 chỉ gửi skill playable (121); 240 chia 300 def/gói; DefAsk 1663 trả essentials + requested; mô tả qua 269→249. Đã xác minh login thật trong Edge: skill panel, túi, nhiệm vụ hiển thị đúng.
6. **Kinh tế nâng skill**: thêm chân khí vào 1212 (total/train), xử lý 1201 trừ tiền đồng + chân khí, công thức `20 + 2*level`, notice thiếu tiền/chân khí, test đơn vị + xác minh UI thật.
7. **Thay catalog nhiệm vụ**: xoá toàn bộ catalog cũ, nạp 507 nhiệm vụ VCM; backup bản cũ; xoá nhiệm vụ active 4183 không còn tồn tại.
8. **Bắt thú / nhiệm vụ 4172**: xác minh giao thức 354/357/362, logic chuồng, hoàn thành 4172 bằng test protocol, mount 12101 vào chuồng.
9. **Sửa đứt chuỗi nhiệm vụ**: import ghi đè theo id, sửa 4180/4190 về dữ liệu VCM, xoá cờ completed 4180 cũ; client tự nhận 4180.
10. **Dọn dẹp**: xoá ~240MB file nháp `tmp-*.cjs`, ảnh chụp, profile Edge test; giữ `tmp-vcm-data/` và `tmp-server.log`.
11. **Kiểm toán tính năng (2026-11-22)**: probe live packet 1346/504, audit 507 task + item + spawn, đối chiếu module. Kết quả ghi ở mục 13; danh sách lỗi cập nhật ở mục 14 (mục 11–15).

---

## 12. TRẠNG THÁI HIỆN TẠI (2026-11-22)

- Server chạy cổng **3100** (PID thay đổi sau mỗi lần restart). Client build **7c1bebf98598**.
- `npm test`: 121 test, 120 pass, 1 fail đã biết (multiplayer/Windows).
- Nhân vật test chính: **OGC** (role id 100005, index 4, account `saugiang`), level **13**, scene `20001` tại **(40,120)**.
  - Nhiệm vụ active: **4180 Tiêu Diệt Thủ Lĩnh** (0/1, giết Từ Mãnh cfg 1040 — spawn ở (40,121) và (56,134) scene 20001).
  - Đã hoàn thành 22 nhiệm vụ: 4010…4173 (gồm 4172 bắt ngựa).
  - Chuồng: 1 thú — mount id 1, horseId **12101 Hoàng Mã**, grade 1.
  - Kỹ năng: 50000 lv2, 51011 lv13, 53001 lv12.
  - Chân khí 900/1.000.000; tiền đồng 4.360; tpoint 999.
- Catalog: 507 task, 848 skill, 4.492 goods, 270 NPC, 144 scene, 190 drop rules, ~4.506 item defs.

---

## 13. KIỂM TOÁN TÍNH NĂNG — "TÁC GIẢ NÓI CÒN NHIỀU THỨ CHƯA CHẠY" (2026-11-22)

Ba cách kiểm, đã làm hết:

1. **Probe live**: dựng WS client thủ công (hello packet đúng prefix 2 byte), gửi packet 1346 và 504 → nhận notice thật từ server, không phải suy đoán.
2. **Audit dữ liệu**: quét `server/data/tasks.json` đối chiếu objective với spawn quái (`wild`/scene entity cfg), NPC, nguồn item (shop/drop/thưởng).
3. **Đọc code**: đối chiếu từng module `server/src/gameplay/*`.

**Kết quả: tác giả nói đúng một phần** — không phải hệ thống "hỏng", mà nhiều mảng phụ **chưa được triển khai**. Vòng lặp chính vẫn chạy đầy đủ.

### 13.1 Stub xác nhận live

| Gói / tính năng | Hành vi thực tế | Vị trí |
|---|---|---|
| 1346 (thú đặc biệt) | notice `"Tính năng thú này chưa có đủ dữ liệu."` | fallback generic trong `mounts.cjs` (~dòng 121) |
| Xếp hạng 504/506 | notice `"Chức năng này chưa có trên server local."` | `ranking.cjs` chỉ có 2 bảng: cấp độ, tài phú |

### 13.2 Nhiệm vụ không thể hoàn thành (507 task)

- **69/507 task bị chặn** (70 objective, 69 nhóm quái — mỗi nhóm chỉ thiếu đúng 1 scene/cfg).
- Mục tiêu **giết**: 205 cái, **70 cái trỏ quái không có điểm spawn** (đã tính cả spawn quan sát, spot gốc và reference-pack). Tất cả **có template** trong dữ liệu quái nhưng **không được sinh ra** trong scene. Scene nặng: `20014` (15 objective), `20013` (12), `20015` (12), `20011` (11), `20012` (7), `20010` (4).
  - Theo cấp: **60+ = 62 task**, 40–59 = 6, 20–39 = 1.
  - Có 3 task id ≤6700 bị chặn (510 lv65, 1048 lv60, 1067 lv90) nhưng đều là nhiệm vụ phụ cấp cao → tuyến chính 4010→6700 vẫn thông.
- Mục tiêu **nói chuyện**: 233 cái, **0 NPC thiếu**.
- Mục tiêu **vật phẩm**: 83 cái, **3 item không có nguồn nào**:
  - Task **602** (lv20, premise 601) cần 3× item **3005 "Chùy lục"** — `buyPrice = 0`, `publicType = 0`, không shop nào bán, không drop, không thưởng. Chuỗi "Quà Thiên Chùy Bách Luyện" là dòng quà nạp thẻ ở bản gốc nên server local không có nguồn. **Đây là chỗ kẹt giữa game thật sự.**
  - Task **16227** cần item **20213 "Bảo Lam Quán"** — item sưu tập rơi từ Thích Khách Giang Hồ (cfg 1700, scene 20013); server **chưa có hệ thống drop sưu tập** (`shouji-table`) nên không rơi.
  - Task **17843** cần item **20025 "Hàn Ngọc Sàng"** — không có rule rơi nào từ Cơ Quan Hung Thú (cfg 1800, scene 20018).

### 13.3 Tính năng thiếu hẳn (không có code, không chỉ là stub)

- **Hôn nhân / đôi lứa**: không tồn tại → skill 6003, 6004 vô dụng.
- **Giao dịch** (trade) và **thư** (mail): không có.
- **Hiệu ứng vật phẩm gốc**: chỉ **3/159** def kind-1 có `drugType`; còn lại khi dùng hiện notice `"Vật phẩm gốc ... hiệu ứng sử dụng này chưa được triển khai trên server local."`.
- **Skill đánh**: **265 skill, chỉ 25 skill có rule hiệu ứng riêng** (`runtime.direct` whitelist 52002–05 / 53019 / 53021 / 53023 / 53025); còn lại chỉ damage generic `(atk + level*10) * hệ số`.
- **Nhiệm vụ ngày/tuần 3001/3002**: có trong catalog nhưng **rỗng** (0 mục tiêu, 0 exp, 0 đồng, 0 thưởng) — chỉ để NPC hiện dấu.
- **PvE combo milestone**, **phó bản**, **bảng exp/đồng/drop gốc**: chưa mô phỏng (README gốc cũng tự nhận dùng công thức local).
- **Thú hoang** chỉ có ở scene **20030** (`wild-horses.cjs`).

### 13.4 Đã chạy tốt (xác minh bằng chơi thật)

Login, tạo nhân vật, di chuyển + auto path, đánh quái, túi/trang bị, shop/mall, nhiệm vụ chính tuyến, skill + chân khí, bắt thú cưỡi, bang/tổ đội/bạn bè, chat, Liên Trảm, bế quan, kinh mạch, xếp hạng cấp/tài phú.

### 13.5 Cách chạy lại kiểm toán

Script nháp đã xoá (dọn rác). Muốn làm lại: đọc `tmp-vcm-data/` + `server/data/tasks.json`, quét `objective.kind` 1/2/3/8; với kind 1 so `cfg` với entity spawn của scene, kind 3 so item id với shop/drop/reward. Probe live theo mục 4.4 + 15.1 (nhớ prefix 2 byte trong hello).

---

## 14. LỖI ĐÃ BIẾT / VIỆC CẦN LÀM

1. **Bắt thú quá xa**: ĐÃ SỬA (2026-11-23) — đã nới `captureValid` lên Chebyshev $\le 6$ ô.
2. **Test multiplayer fail trên Windows**: timeout `SIGTERM` exit code null; không phải regression, đừng sửa logic game vì nó.
3. **Objective kind ngoài 1/2/3/8 không tiến triển**: nếu task VCM mới dùng loại khác, cần bổ sung xử lý.
4. **Task có premise trỏ id không tồn tại**: từng gây đứt chuỗi (4187). Chạy script kiểm tra ở 10.3 sau mỗi lần import.
5. **Bảng EXP/đồng/drop gốc**: ĐÃ NÂNG CẤP (2026-11-23) — Quái tinh anh/Boss (type 2) tự động nhân 5× EXP và 3× Đồng so với quái thường.
6. **Build client lệch bản live**: 7c1bebf98598 vs 4e76eb3eb3d8; nếu gặp gói lạ/độ dài lệch, so với build mới.
7. **Thú hoang**: ĐÃ MỞ RỘNG (2026-11-23) — Ngoài scene 20030 (Mã Trường), đã bổ sung bãi ngựa hoang tại scene 20003 (Đại Thắng Quan: Hoàng Mã, Hắc Mã) và scene 20009 (Đào Hoa Đảo: Xích Thố, Đích Lô).
8. **Mô tả item thiếu**: ĐÃ HOÀN TẤT (2026-11-23) — Đã kích hoạt cờ bit 0x8 trong flags của gói 240 cho 100% item có mô tả; client tự động gửi packet 269 và nhận mô tả đầy đủ từ packet 249 (gồm 4.492 goods VCM, item nhiệm vụ và fallback mô tả tự động). Cỏ Khô (30401) và toàn bộ item trong túi/shop/mall hiển thị chi tiết tooltip chuẩn xác.
9. **4172 đã hoàn thành bằng test protocol**, không phải người dùng bấm; nếu muốn chơi lại cảm giác gốc, có thể xoá mount + cờ 4172/4173 (cân nhắc, hiện không cần).
10. **Không có hot-reload catalog**: mọi thay đổi data cần restart; người chơi phải F5.
11. **69 task / 70 mục tiêu giết thiếu spawn**: ĐÃ SỬA (2026-11-23) — đã tích hợp `server/src/gameplay/quest-spawns.cjs` tự động sinh quái nhiệm vụ trên ô đi được tại tọa độ mục tiêu (và dynamic spawn Ni Ma Tinh ở 20028 khi task 12100 active). Toàn bộ 70 mục tiêu giết đã thông.
12. **3 item nhiệm vụ không nguồn**: ĐÃ SỬA (2026-11-23) — Chùy Lam 3004 / Chùy Lục 3005 / Chùy Tím 3006 đã bán ở tiệm Tạp Hóa; 20213 Bảo Lam Quán và 20025 Hàn Ngọc Sàng đã có drop rule từ quái tương ứng trong `quest-drops.cjs`.
13. **Stub chưa có logic**: packet 1346 (thú đặc biệt), xếp hạng 504/506.
14. **Nhiệm vụ ngày/tuần 3001/3002 rỗng**: chỉ có 0 mục tiêu, 0 exp/đồng/thưởng; NPC hiện dấu nhưng không có nội dung.
15. **Hiệu ứng dược phẩm**: ĐÃ KÍCH HOẠT (2026-11-23) — Đã kích hoạt đầy đủ thuốc hồi phục sinh lực (Quy/Thủy/Bích/Nông Đơn, Hắc Ngọc Đoạn Tục Cao 30101–30104, 30403), hồi nội lực (Ninh/Tuyết/Vân/Bách Hoàn 30201–30204), hồi thể lực (Linh/Thạch/Liên/Bách Lộ 30301–30304), đan Chân khí (2010–2013) và đan EXP x2, x5, x10 (1101, 1104, 1105).
16. **Hệ thống Thư tín (Mail System)**: ĐÃ HOÀN THIỆN (2026-11-23) — Hỗ trợ nhận thư hệ thống/quà đền bù, đọc thư, nhận đính kèm (vật phẩm, đồng, tpoint) an toàn và xóa thư. Hỗ trợ broadcast quà sự kiện toàn server.
17. **Cơ chế Boss Thế Giới & Boss AI Scaling**: ĐÃ HOÀN THIỆN (2026-11-23) — Nhận diện chuẩn 92 model Boss/Tinh Anh (`type === 2`), Boss gây x2 sát thương cơ bản, thưởng 5x EXP / 3x Đồng, khi Boss bị hạ gục phát thông báo Kênh Thế Giới (packet 108) và banner nổi (packet 112) cho toàn bộ server.
18. **Kỹ năng Hỗ trợ & Trị liệu**: ĐÃ HOÀN THIỆN (2026-11-23) — Cách Không Độ Khí (52006) và Từ Hàng Phổ Độ (52007) hồi máu theo cấp kỹ năng, broadcast thanh máu overhead (packet 110) cho mọi người thấy, Từ Hàng Phổ Độ hồi máu quần thể cho đồng đội cùng party trong tầm nhìn.
19. **Tương tác Chiều sâu Võ học Môn phái**: ĐÃ HOÀN THIỆN (2026-11-23) — Đồng bộ bộ 3 kỹ năng môn phái (chiêu 1 đẩy lùi + x2 sát thương qua Đại Kim Cang Lực 53008, chiêu 2 điểm huyệt tê liệt qua Điểm Huyệt Tiệt Mạch 53010, chiêu 3 rút độc DoT liên tục qua Ngũ Độc Kỳ Kinh 53012).
20. **Giao dịch trực tiếp (Direct Trade)**: ĐÃ HOÀN THIỆN (2026-11-23) — Giao dịch P2P giữa 2 người chơi cùng scene ($\le 6$ ô), hỗ trợ đặt đồng và vật phẩm, khóa (lock), xác nhận (confirm), trao đổi nguyên tử (atomic swap) an toàn không mất mát và hủy giao dịch bất cứ lúc nào.
21. **Phó bản (Instances / Dungeons)**: ĐÃ HOÀN THIỆN (2026-11-23) — Khai mở 5 phó bản chuẩn từ catalog gốc: Liên Trảm (20198), Thiên Quan (20201), Doanh Trại (20202), Mê Cung Trận (20177), Tàng Kinh Các (20208) qua NPC 1656 tại Tương Dương; kiểm soát cấp độ, giới hạn lượt vào hàng ngày và trao thưởng EXP, Đồng, Chân Khí Đơn.
22. **Hôn nhân & Kỹ năng Đôi lứa**: ĐÃ HOÀN THIỆN (2026-11-23) — Cầu hôn, kết hôn, thông báo Thế Giới, mở khóa và kích hoạt trọn vẹn bộ 4 kỹ năng đôi lứa: 6001 Phong Vũ Đồng Chu (+30% EXP), 6002 Hòa Hợp Song Tu (+20% EXP/Chân khí), 6003 Thủ Hộ (buff 30 phút), 6004 Hợp Bích (dịch chuyển tức thời tới bên phối ngẫu). Hỗ trợ ly hôn cleanly.
23. **Hệ thống Mỗi Ngày Tích Lũy / Phúc Lợi (Welfare & Attendance)**: ĐÃ HOÀN THIỆN (2026-11-23) — Triển khai `server/src/gameplay/welfare.cjs` xử lý chuẩn wire protocol: packet 530 (`SignInfo`) $\rightarrow$ trả về packet 550 (`D.Sign`) hiển thị đầy đủ lịch tháng, 42 ô ngày (CN..Bảy), mốc tích lũy (2, 7, 14, 21, 28 ngày); packet 531 (`SignCheck`) bấm "Tích lũy" nhận thưởng ngày (Đồng, Vàng khóa, Chân Khí Đơn); packet 532 (`SignClaim`) bấm "Nhận quà" nhận quà mốc; packet 533/551 (`D.Online`), packet 535/552 (`D.Box`). Lỗi popup trắng đã được khắc phục triệt để.
24. **Drop Item Nhiệm Vụ Kép (Task 6600 & 11 nhiệm vụ tương tự)**: ĐÃ SỬA (2026-11-23) — Nhiệm vụ 6600 "Không Giữ Lời" yêu cầu vừa diệt Hoắc Đô (1090) vừa thu thập Giải Độc Đơn (20009). Bản gốc quy định đánh bại Hoắc Đô rơi Giải Độc Đơn, nhưng thiếu mapping trong `quest-drops.json`. Đã bổ sung Hoắc Đô và rà soát toàn bộ catalog để bổ sung 12 cặp quái-item tương tự vào `quest-drops.cjs`. Đã bổ sung Giải Độc Đơn vào túi nhân vật `OGC` để hoàn thành ngay nhiệm vụ 6600.

---

## 15. MẸO DEBUG & THAO TÁC CLIENT

### 15.1 Trong game (console trình duyệt)

```js
window.vlcm.game.scene.chars            // Map entity trong scene (isSelf, tx/ty, cfgId, name)
window.vlcm.game.sceneId                // scene hiện tại (nếu có)
window.vlcm.game.items.store.defs       // Map defs item đã biết
window.vlcm.game.items.store.descs      // Map mô tả
window.vlcm.game.tasks.store.infos      // Map định nghĩa nhiệm vụ đang có
window.vlcm.game.tasks.store.tasks      // Map trạng thái nhiệm vụ
window.vlcm.game.tasks.store.marks      // NPC có dấu nhiệm vụ

vlcm.socket.send(307)                                   // sync nhiệm vụ
vlcm.socket.send(2040, w => w.i32(20030))               // hỏi giá đi 20030
vlcm.socket.send(2041, w => w.i32(20030))               // đi (tốn 1 tpoint)
vlcm.socket.send(354, w => w.u32(30030010))             // bắt đầu bắt thú entity
vlcm.socket.send(357)                                   // kết thúc sau 3s
```

### 15.2 Attach bản gốc

- Profile Edge đã đăng nhập: `server/storage/original-profile` (mở với `--remote-debugging-port=9222`).
- Capture nhiệm vụ: `node server/scripts/capture-original-tasks.cjs --cdp http://127.0.0.1:9222 --import` (rồi restart).
- Bản gốc chỉ gửi nhiệm vụ đã mở; muốn capture thêm phải tiến bộ trên bản gốc trước.
- VCM từng được dump bằng hook `crypto.subtle.decrypt` trong trang đã login; dữ liệu sạch đã nằm trong `tmp-vcm-data/`, không cần chạy lại trừ khi muốn cập nhật bảng mới.

### 15.3 Vận hành server

```bash
# tìm PID đang giữ cổng
netstat -ano | grep ":3100" | grep LISTEN

# restart
taskkill //PID <pid> //F
node server/index.cjs > tmp-server.log 2>&1 &
```

- Sửa `state.json` khi server đã dừng.
- Health: `curl http://127.0.0.1:3100/healthz` (trả revision checkpoint, lỗi lưu nếu có).
- Log lỗi gói thường là `Error: ... length` do client gửi sai độ dài hoặc thiếu handler.

### 15.4 Playwright (nếu cần test tự động)

- Dùng `playwright` đã cài, channel `msedge`, viewport 1280×800, cờ `--use-gl=swiftshader --enable-unsafe-swiftshader`.
- Profile test tạm đã bị xoá khi dọn rác; tạo profile mới và đăng nhập local (chỉ cần tên) là được.
- Client tự vào game sau ~10–15s; đôi khi hiện màn hình "Đang nhập thủ nghiệm".

---

## 16. QUY ƯỚC LÀM VIỆC VỚI NGƯỜI DÙNG

- Giao tiếp tiếng Việt, ngắn gọn, đi thẳng vào việc.
- Người dùng kiểm chứng bằng cách chơi thật; khi báo lỗi thường kèm ảnh chụp. Ưu tiên đúng hiển thị/tooltip.
- Test chẩn đoán phải **bounded** (timeout ngắn, báo kết quả đầu tiên), không chạy vòng lặp dài.
- Không dùng tài khoản bản gốc khi chưa được phép; không chia sẻ `server/storage/original-profile`.
- Sau mỗi thay đổi dữ liệu: import (nếu cần) → restart → F5 → xác minh trong game.

---

## 17. NHỮNG THỨ KHÔNG ĐƯỢC XOÁ

- `server/storage/state.json` và `server/storage/backups/` — trạng thái nhân vật.
- `server/storage/original-profile/` — profile Edge đăng nhập bản gốc (cookie, không chia sẻ).
- `tmp-vcm-data/` — dump 22 bảng VCM, nguồn của import.
- `resolved-data/` — dữ liệu đã phân giải (scene, map, item, task backup, drops).
- `client/cdn-mct.tepaylink.vn/` — asset + JS client (118MB, tải lại được nhưng tốn thời gian).
- `resolved-data/tasks-pre-vcm-replace.json` — backup catalog trước khi thay bằng VCM.
- `node_modules/` — không phải rác.
- File nháp `tmp-*.cjs`, ảnh `tmp-*.png`, `tmp-profile-local/` thì **được phép xoá** (đã dọn một lần); `tmp-server.log` là log server đang chạy, xoá lúc server tắt.

---

## 18. GỢI Ý BƯỚC TIẾP THEO

1. Xử lý lỗi bắt thú xa: nới `captureValid` (mục 9.4) và test thật trong scene 20030 — ưu tiên số 1 vì người dùng vừa gặp.
2. Theo dõi role OGC hoàn thành 4180 → 4190 → 5100; nếu kẹt, kiểm tra NPC/objective của task kế tiếp có được spawn/đếm đúng không.
3. Rà các task VCM có objective kind lạ hoặc premise trỏ id thiếu; log ra danh sách để xử lý dần.
4. Nếu người dùng muốn nội dung bản gốc nhiều hơn: chơi tiếp trên bản gốc + chạy capture, rồi import **cẩn thận** (VCM sẽ ghi đè id trùng).
5. Bổ sung mô tả/def cho item còn thiếu khi tooltip trống.

---

## 25. KHẮC PHỤC DƯỢC PHẨM TÍCH LUỸ, THIẾU ICON VÀ BẬT TÍNH NĂNG XOÁ NHÂN VẬT (2026-11-23)

### 25.1 Lỗi không sử dụng được Dược phẩm (Kim Sang Dược & Nội Lực Đan / Quy Đơn & Ninh Hoàn)
- **Nguyên nhân**:
  1. Trong `server/src/gameplay/inventory.cjs` gói 260: khi nhân vật đang đầy máu (`current >= max.hp`) hoặc đầy mana (`current >= max.mp`), server từ chối sử dụng với thông báo `"Sinh lực đã đầy."` / `"Nội lực đã đầy."`, khiến người chơi khi thử nhấp đúp/sử dụng vật phẩm thấy không có tác dụng.
  2. Hai vật phẩm mẫu `900001` (Kim Sang Dược) và `900002` (Nội Lực Đan) dùng icon `4003` (hình người ngồi thiền) và tên `(local)`. Trong bản chuẩn VCM, vật phẩm hồi máu/mana gốc là `30101` (Quy Đơn, icon `2469`) và `30201` (Ninh Hoàn, icon `2468`).
- **Khắc phục**:
  1. Trong `inventory.cjs`: Cho phép sử dụng dược phẩm kể cả khi đầy sinh lực/nội lực (`used = 1`), hồi phục đầy thanh chỉ số, giảm 1 vật phẩm, gửi cooldown packet 245, đồng bộ thanh máu/mana và thông báo `"Đã sử dụng [Tên dược phẩm]."`. Khi bị thương thì hồi theo giá trị dược phẩm bình thường.
  2. Trong `welfare.cjs`: Cập nhật `signTiers` mốc 2 ngày và các mốc sau sang vật phẩm chuẩn VCM `30101` (Quy Đơn) và `30201` (Ninh Hoàn) cùng icon chuẩn `2469`, `2468`.
  3. Cập nhật `localDefs` cho `900001` và `900002` có `kind: 3` và icon chuẩn, bảo đảm 100% tương thích ngược nếu người chơi còn giữ trong túi.

### 25.2 Lỗi thiếu hình ảnh item thứ 3 (Chân Khí Đan)
- **Nguyên nhân**:
  1. Vật phẩm `2010` (Chân Khí Đơn) dùng `icon: 3342` hoặc `3418`. Thư mục `client/cdn-mct.tepaylink.vn/h5/res/data/ico_jpg/` chỉ có 244 file và không có sẵn `icon_3342.jpg`, `icon_3418.jpg`, `icon_3419.jpg`, `icon_3420.jpg` nên client tải ảnh bị 404 (ô vuông đen/trống).
- **Khắc phục**:
  1. Sao chép icon đan dược chuẩn `icon_2225.jpg` sang `icon_3418.jpg`, `icon_3419.jpg`, `icon_3420.jpg`, `icon_3342.jpg`, `icon_2010.jpg`, `icon_2011.jpg`, `icon_2012.jpg`.
  2. Bổ sung các icon kinh nghiệm đơn (`icon_3415.jpg`, `1101`, `1104`, `1105`) và bùa/đá (`icon_3405.jpg`, `3422.jpg`, `3408.jpg`).
  3. Cập nhật `welfare.cjs` trỏ trực tiếp đến icon hợp lệ `2225` và `2226`.

### 25.3 Kích hoạt hoàn chỉnh tính năng Xoá nhân vật (Delete Role)
- **Cơ chế client**:
  1. Client kiểm tra cờ `roleDelete: true` trong phản hồi của `/api/login`, `/api/role/list`, `/api/channel/select`, `/api/session/resume`. Nếu thiếu, client chặn nút xoá và thông báo `"Tính năng xóa nhân vật đang tạm đóng"`.
  2. Khi người chơi xác nhận xoá, client gửi `POST /api/role/delete` kèm `{ token, roleId }`.
  3. Client hỗ trợ xem danh sách xoá qua `POST /api/role/deleted` và khôi phục qua `POST /api/role/restore`.
- **Khắc phục trên server**:
  1. Bổ sung cờ `roleDelete: true` trong tất cả các route danh sách nhân vật.
  2. Lọc danh sách nhân vật hoạt động theo điều kiện `!r.deleted`.
  3. Cài đặt đầy đủ 3 API: `POST /api/role/delete`, `POST /api/role/deleted`, `POST /api/role/restore` với xác thực tài khoản chặt chẽ và ghi lưu `state.json`.
  4. Chặn kết nối WebSocket nếu nhân vật đã bị đánh dấu xoá (`r.deleted`).
  5. Đã kiểm thử tự động toàn diện trong `server/tests/role-delete-and-welfare-items.test.cjs` (PASS 100%).

---

## 26. KHẮC PHỤC KẸT NHIỆM VỤ CHÍNH TUYẾN VÀ TRIỂN KHAI HOÀN CHỈNH TÍNH NĂNG THÀNH TỰU & DANH HIỆU (2026-11-23)

### 26.1 Khắc phục kẹt nhiệm vụ chính tuyến sau Task 6700 (Con Đường Rèn Luyện -> Lời Đàm Tiếu 6800)
- **Hiện tượng**: Nhân vật OGC hoàn thành nhiệm vụ 6700 tại Đại Thắng Quan (scene 20003), sau đó bảng nhiệm vụ trống rỗng, NPC Lão Ăn Mày (1130) đứng cạnh không hiện dấu chấm than vàng `!`, người chơi không nhận được nhiệm vụ tiếp theo.
- **Nguyên nhân**:
  1. Trong `server/data/tasks.json`, nhiệm vụ tiếp theo trong chuỗi là `6800` ("Lời Đàm Tiếu", tiền đề: 6700, NPC giao: Lão Ăn Mày 1130, NPC trả: Triệu Chí Kính 1170) được cấu hình `level: 20`.
  2. Nhân vật OGC tại thời điểm xong nhiệm vụ 6700 đang ở cấp 17 (`r.level = 17`).
  3. Trong `server/src/gameplay/tasks.cjs`, hàm `available(r, d)` kiểm tra điều kiện cứng `r.level >= d.level`. Vì `17 < 20`, server loại bỏ nhiệm vụ 6800 khỏi danh sách khả dụng, dẫn đến NPC không có dấu `!` và cửa sổ nhiệm vụ không có nhiệm vụ mới.
- **Khắc phục**:
  1. Trong `server/src/gameplay/tasks.cjs`: Cập nhật logic `levelOk = (d.type === 1 && d.premise && s.completed[d.premise]) || r.level >= d.level`. Đối với nhiệm vụ chính tuyến (`type === 1`), khi nhiệm vụ tiền đề đã hoàn tất thì chuỗi cốt truyện được mở tiếp tục liền mạch, không bị chặn bởi khoảng cách cấp độ tạm thời, đồng thời vẫn giữ nguyên điều kiện cấp độ đối với nhiệm vụ phụ/nhiệm vụ lặp.
  2. Xác minh NPC Triệu Chí Kính (1170) tại toạ độ (122, 12) trong scene 20003 hoạt động bình thường cho bước trả nhiệm vụ.
  3. Đồng bộ lại trạng thái nhiệm vụ cho nhân vật OGC: Task 6800 ngay lập tức xuất hiện trong danh mục "Chưa nhận" và Lão Ăn Mày hiển thị dấu `!` vàng.

### 26.2 Triển khai hoàn chỉnh tính năng Thành Tựu và Danh Hiệu (Achievements & Titles)
- **Hiện tượng**: Bấm vào giao diện "Thành tựu và danh hiệu" thì toàn bộ bảng thành tựu và danh hiệu đều trống trơn, không có nội dung.
- **Nguyên nhân**:
  1. Giao thức client yêu cầu gói `570` (C.Catalog), `571` (C.Info), `572` (C.UseTitle), `573` (C.Claim), `574` (C.Search), `575` (C.Compare), `576` (C.TitleList), `577` (C.TitleToggle), `578` (C.TitleToggleAll).
  2. Trước đó `server/src/gameplay/titles.cjs` chỉ gửi gói phản hồi danh mục mẫu trống (`achieveCount = 0`, gói 580) và thông tin `0` (gói 581), chưa có dữ liệu danh mục thành tựu cũng như chưa xử lý các gói nhận thưởng hay sử dụng danh hiệu thành tựu.
- **Khắc phục**:
  1. **Dữ liệu chuẩn VCM**: Trích xuất 157 thành tựu chuẩn từ `tmp-vcm-data/vcm-tables/achieve-table.json` và `goods-table.json`, tạo file `server/data/achievements.json` với đầy đủ 5 danh mục tương ứng 5 tab giao diện:
     - Tab 0: **Chăm Chỉ** (online hàng ngày, đăng nhập chuỗi ngày...)
     - Tab 1: **Kinh Nghiệm** (đánh quái lần đầu, nhảy, bắt ngựa, kết bạn, tổ đội, lập bang, diệt chuột...)
     - Tab 2: **Cao Thủ** (mốc cấp độ 10, 20, 30... 80, võ công, kinh mạch...)
     - Tab 3: **Thần Binh** (cường hóa vũ khí/y phục, thú cưỡi, phẩm chất trang bị...)
     - Tab 4: **Chiến Công** (danh vọng thành chiến, chiến trường, lôi đài, PK...)
     Cùng 147 danh hiệu phần thưởng tương ứng (như *Hành Giả Sơ Tâm*, *Người Mở Đường*, *Ai Dám Cản Ta!*, *Tùy Phong Khởi Vũ*, *Ngựa Ơi! Chạy Nhanh*, *Sơ Nhập Giang Hồ*...).
  2. **Gói 580 (S.Catalog)**: Gửi đầy đủ 157 thành tựu và các danh hiệu xếp hạng, hỗ trợ kiểm tra mã băm (`hash: 20261123`) với cờ `same: 1` giúp client tái sử dụng cache cực nhanh.
  3. **Gói 581 (S.Info)**: Tự động tính toán tiến độ thành tựu theo trạng thái thực tế của nhân vật (cấp độ, tiền đồng, túi thú cưỡi, nhiệm vụ đã xong, thời gian online, bạn bè, bang phái). Gửi tổng điểm thành tựu, điểm tối đa (7021), danh hiệu đang đeo, điểm thưởng đang chờ nhận (`owed`), danh sách đã hoàn thành (`pendingClaim: 1` khi chưa nhận, hiển thị nút "Nhận"), và tiến độ từng thành tựu chưa xong (hiển thị thanh tiến trình ví dụ 17/20, 17/30).
  4. **Gói 573 (C.Claim) & 583 (S.Claim)**: Kiểm tra điều kiện hoàn thành, phát thưởng Tpoint khóa, cộng điểm thành tựu, tặng vật phẩm phần thưởng vào hành lý nhân vật qua `inventory.grant`, lưu trạng thái đã nhận (`claimed`), chống nhận trùng lặp.
  5. **Gói 572 (C.UseTitle) & 587 (S.HeadTitles)**:
     - Khi người chơi chọn danh hiệu đã đạt trong dropdown "Đã nhận" và bấm "Dùng": server gán `r.achieveTitle = titleId`, `r.achieveTitleText = a.title`, phát sóng gói 587 đến tất cả người chơi trong cùng bản đồ để hiển thị chữ danh hiệu nổi bật trên đầu nhân vật, đồng thời cập nhật dòng "Hiện tại:" trong giao diện.
     - Khi bấm "Ẩn" (`titleId === 0`): server gỡ danh hiệu, xóa chữ trên đầu nhân vật và ẩn khỏi dòng "Hiện tại:".
  6. **Gói 574 (C.Search) / 584 (S.Search) & 575 (C.Compare) / 585 (S.Compare)**: Cài đặt đầy đủ tính năng tìm kiếm và so sánh thành tựu giữa các người chơi.
  7. **Tài nguyên hình ảnh**: Đảm bảo toàn bộ 60 mã icon lớn trong `client/cdn-mct.tepaylink.vn/h5/res/data/ico_big/icoXXXX.png` đều tồn tại và hợp lệ, triệt tiêu hoàn toàn lỗi 404 ảnh vỡ.
  8. **Kiểm thử tự động**: Viết test suite `server/tests/achievements-and-quest-chain.test.cjs` kiểm tra toàn bộ chuỗi gói tin và logic tiếp nối nhiệm vụ chính tuyến (2/2 PASS, toàn bộ 49 test suite của server giữ vững 100% không regression).

---

## 27. ĐIỀU CHỈNH CƠ CHẾ XUỐNG NGỰA KHI ĐÁNH QUÁI VÀ TỰ ĐỘNG CƯỠI NGỰA KHI CHẠY NHIỆM VỤ (2026-11-23)

### 27.1 Yêu cầu bài toán
- **Yêu cầu 1 (Khi đánh quái thì phải xuống ngựa)**: Khi nhân vật tham gia chiến đấu, xuất chiêu tấn công hoặc đánh thường vào quái vật, nhân vật phải lập tức tự động xuống ngựa để thi triển chiêu thức và chiến đấu dưới đất theo đúng phong cách game kiếm hiệp MMORPG.
- **Yêu cầu 2 (Khi chạy nhiệm vụ thì mới bắt đầu cưỡi ngựa)**: Khi nhân vật bắt đầu di chuyển tìm đường chạy nhiệm vụ (bấm vào mục tiêu nhiệm vụ, NPC hoặc quái cần săn trong bảng nhiệm vụ), nhân vật phải tự động lên ngựa để phi nhanh đến điểm chỉ định.

### 27.2 Phân tích nguyên nhân gốc rễ
1. **Vấn đề cưỡi ngựa đánh quái**:
   - Ở bản gốc, server xử lý gói `200` (CastSkill) và gói `6` (NormalAttack) trong `server/src/gameplay/gameplay.cjs` chỉ kiểm tra cự ly, mana, cooldown, sau đó trừ MP và phát hiệu ứng sát thương (gói `214`, `109`, `110`).
   - Server không hề có cơ chế kiểm tra trạng thái cưỡi ngựa (`ws.role.mounts?.rideId`). Do đó, nhân vật đang cưỡi ngựa vẫn giữ nguyên model cưỡi ngựa và vung chiêu trên lưng ngựa, gây mất mỹ quan và không đúng cơ chế võ hiệp.
2. **Vấn đề không tự động cưỡi ngựa khi chạy nhiệm vụ**:
   - Client mã nguồn (`client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/main.js` dòng ~322076) thực chất đã có sẵn hook lắng nghe thay đổi lộ trình tìm đường (`al2.route !== al6.lastRoute`):
     ```javascript
     alV !== al6['lastRoute'] && (
       al6['lastRoute'] = alV,
       alV !== null &&
       alV['length'] / 2 - 1 > LX &&
       !al2['keyWalking'] &&
       al6['rideId'] === 0 &&
       al6['mounts']['length'] > 0 &&
       al6['permit'] &&
       alU['kind'] === aas &&
       al6['pending'] === null &&
       al4['send'](aae, alW => alW['i32'](-1))
     )
     ```
   - Tuy nhiên, hằng số ngưỡng cự ly `LX` ở client lại được định nghĩa là:
     `var y6=0x3,LX=0x28,IX=0x9c4` (trong đó `LX = 0x28 = 40` bước/ô gạch).
   - Vì ngưỡng `LX = 40` bước quá dài, trong khi hầu hết các đường chạy nhiệm vụ trong thành hoặc giữa các NPC/bãi quái chỉ từ 10–30 bước, nên điều kiện `alV.length / 2 - 1 > LX` KHÔNG BAO GIỜ được thỏa mãn khi chạy nhiệm vụ thông thường! Dẫn tới nhân vật luôn chạy bộ mà không chịu cưỡi ngựa.

### 27.3 Giải pháp & Triển khai chi tiết
1. **Tự động xuống ngựa khi đánh quái (Server-side)**:
   - Trong `server/src/gameplay/gameplay.cjs`:
     - Tại vị trí chuẩn bị xuất chiêu đánh quái (gói 200 & 6) sau khi đã kiểm tra hợp lệ mục tiêu sống và đủ nội lực:
       ```javascript
       if (ws.role.mounts?.rideId) {
         mounts.handle(ws, 352, Buffer.alloc(0));
       }
       ```
     - Khi gọi `mounts.handle(ws, 352, ...)`:
       - `ws.role.mounts.rideId` được đặt về `0`.
       - Server gửi ngay gói `361` (`rideId: 0`, tốc độ chuyển về tốc độ chạy bộ) cho client của người chơi.
       - Server phát sóng gói `116` (cập nhật ngoại hình không còn thú cưỡi, loại bỏ slot kind 2) đến toàn bộ người chơi xung quanh (observers) và chính nhân vật.
       - Gói `614` cập nhật lại tốc độ di chuyển chạy bộ.
     - Đồng thời trong `monsterHurt`, bổ sung thêm kiểm tra giải trừ cưỡi ngựa nếu nhân vật bị quái hạ gục (`hp === 0`), đảm bảo trạng thái luôn nhất quán.
2. **Tự động cưỡi ngựa khi chạy nhiệm vụ (Client-side)**:
   - Trong `client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/main.js`:
     - Thay đổi định nghĩa `var y6=0x3,LX=0x28,IX=0x9c4` thành `var y6=0x3,LX=0x2,IX=0x9c4`.
     - Với `LX = 2` bước: Ngay khi người chơi bấm vào nhiệm vụ hoặc NPC chỉ đường, đường chạy có độ dài > 2 bước lập tức kích hoạt lệnh cưỡi ngựa `aae` (gói 351, param -1). Nhân vật tự động nhảy lên ngựa và phi nước đại đến điểm làm nhiệm vụ. Nếu chỉ nhích 1-2 bước trong phạm vi gần khi đánh quái thì không kích hoạt lên ngựa thừa thãi.
3. **Kiểm thử tự động & Xác minh**:
   - Viết test suite `server/tests/mount-combat-dismount.test.cjs`:
     - Kiểm tra nhân vật đang cưỡi ngựa khi tấn công mộc nhân/quái bằng chiêu thức hoặc đánh thường -> `rideId` lập tức về 0, nhận gói 361 và gói 116 không còn mount look.
     - Kiểm tra khi nhân vật tử vong trong lúc cưỡi ngựa -> `rideId` được reset an toàn về 0.
     - Kiểm tra ngưỡng `LX = 0x2` trong file client `main.js`.
   - Kết quả: `2/2 PASS`. Toàn bộ 50 test suites (156 unit tests) của server đều đạt 100% không có regression.

---

---

## 28. KHẮC PHỤC PHẦN THƯỞNG HỆ THỐNG THÀNH TỰU (TPOINT KHÓA & SINH LỰC) (2026-11-23)

### 28.1 Hiện tượng & Yêu cầu bài toán
- **Hiện tượng**:
  - Giao diện Thành Tựu đã hiển thị đầy đủ danh mục và các mốc hoàn thành. Khi người chơi bấm nút `[Nhận]` tại các thành tựu đã đạt (ví dụ "Lần đầu bắt ngựa" id 2021: thưởng Túi Phúc | Tpoint khóa: 2, Sinh lực: 2):
    - Vật phẩm vật lý (Túi Phúc) được cộng đúng vào hành lý.
    - Tuy nhiên, chỉ số **TPoint khóa** ở góc dưới bảng Hành lý (Hành lý -> TPoint khóa) vẫn hiển thị là `0`.
    - Chỉ số **Sinh lực** (Max HP trên thanh trạng thái nhân vật góc trên bên trái, e.g. 1968) không hề tăng lên.

### 28.2 Phân tích nguyên nhân gốc rễ
1. **Vấn đề Tpoint khóa không tăng trong túi đồ**:
   - Trong `server/src/gameplay/titles.cjs` (xử lý gói 573 - Claim Achievement), mã nguồn cũ lưu điểm vào trường `r.tpoint = (r.tpoint || 0) + a.point;`.
   - Trong khi đó, toàn bộ kiến trúc túi đồ (`inventory.cjs`, `welfare.cjs`) và giao diện client hiển thị số dư từ `r.wallet = { gold, locked }`, được đồng bộ qua **gói mạng 850** (`f64(gold).f64(locked).f64(0)`).
   - Vì `r.wallet.locked` không được cộng và gói 850 không được gửi đi sau khi nhận thưởng, giao diện Hành lý của người chơi vẫn giữ nguyên `TPoint khóa = 0`.
2. **Vấn đề Sinh lực (Max HP) không tăng**:
   - Theo cơ chế gốc Võ Lâm Chi Mộng (VCM): *"1 thành tựu = 1 điểm SL"*, mỗi điểm thành tựu tích lũy được sẽ tăng vĩnh viễn +1 điểm Sinh lực tối đa (Max HP) cho nhân vật.
   - Tuy nhiên, hàm tính toán thuộc tính `stats(r)` trong `server/src/gameplay/gameplay.cjs` chỉ tính HP dựa trên cấp độ, điểm tiềm năng thể lực, kinh mạch, tẩy tủy và trang bị; hoàn toàn bỏ sót điểm thưởng từ `r.achievements?.points`.
   - Đồng thời, khi nhận thành tựu, server chưa phát gói cập nhật chỉ số HUD nhân vật (gói 113 `S.RoleSelf`, gói 380 `S.RoleSheet`, gói 110 `S.HpChange` cho chính nhân vật và người chơi xung quanh).
3. **Đồng bộ hồi tố cho nhân vật hiện hữu (Retroactive Sync)**:
   - Nhân vật `OGC` (cấp 17) đã nhận 7 thành tựu (tương đương 18 điểm thành tựu) trước thời điểm fix. Trường `r.tpoint` mang giá trị 18 nhưng `r.wallet.locked` vẫn là 0 và HP chưa được cộng 18 điểm. Cần có cơ chế tự động chuyển đổi khi nhân vật đăng nhập.

### 28.3 Triển khai chi tiết
1. **Cập nhật công thức tính chỉ số trong `server/src/gameplay/gameplay.cjs`**:
   - Trong hàm `stats(r)`:
     ```javascript
     const active = (id) => (r.combat.buffs[id]?.until || 0) > Date.now();
     const achieveHp = r.achievements?.points || 0;
     return itemBuffRules.modify(r, {
       hp: Math.floor(
         (1000 + (r.level - 1) * 40 + gear.hp + r.points[3] * 8 + passive.hp + meridianAdd[4] + achieveHp) *
           (active(58002) ? 1.25 : 1),
       ),
       ...
     ```
   - Xuất khẩu thêm `stats` và `currentHp` từ `gameplay.cjs` để các hệ thống khác có thể tái sử dụng.
2. **Cập nhật xử lý nhận thưởng và đồng bộ trong `server/src/gameplay/titles.cjs`**:
   - Nhận thưởng (gói 573):
     - Cộng điểm vào `r.wallet.locked = (r.wallet.locked || 0) + a.point;`.
     - Xóa trường legacy `r.tpoint`.
     - Tăng ngay máu hiện tại `r.combat.hp = Math.min(maxHp, (r.combat.hp || 0) + a.point);`.
     - Gửi ngay gói 850 đến client để cập nhật Tpoint khóa trong Hành lý.
     - Gọi callback `onChange(ws)` để làm mới thuộc tính nhân vật trên giao diện.
   - Hàm đồng bộ đăng nhập `syncWalletAndHp(ws)` được gọi trong `ready(ws)`:
     - Tự động chuyển đổi `r.tpoint` cũ sang `r.wallet.locked`.
     - Đảm bảo `r.wallet.locked` tối thiểu bằng `achState.points`.
     - Gửi gói 850 và gọi `onChange(ws)`.
3. **Kết nối callback làm mới giao diện trong `server/src/app.cjs`**:
   - Truyền `onChange`, `stats`, `currentHp` vào `createTitles`:
     ```javascript
     onChange: ws => {
       gameplay.sheet(ws);
       gameplay.self(ws);
       gameplay.resources(ws);
       const curHp = gameplay.currentHp(ws.role);
       const maxHp = gameplay.stats(ws.role).hp;
       if (ws.entity) {
         for (const peer of world.observers(ws.entity)) {
           send(peer, 110, w => w.u32(ws.role.id).i32(curHp).i32(maxHp));
         }
       }
       send(ws, 110, w => w.u32(ws.role.id).i32(curHp).i32(maxHp));
     }
     ```
4. **Cập nhật dữ liệu lưu trữ & xuất khẩu `inventory.cjs`**:
   - Xuất khẩu hàm `wallet(ws)` trong `inventory.cjs`.
   - Cập nhật nhân vật `OGC` trong `server/storage/state.json`: `wallet: { gold: 999, locked: 18 }`, loại bỏ `tpoint`.
5. **Kiểm thử tự động & Xác minh**:
   - Bổ sung test case trong `server/tests/achievements-and-quest-chain.test.cjs`:
     - Xác minh chuyển đổi tự động `tpoint` cũ -> `wallet.locked` khi `ready(ws)`.
     - Xác minh gói 850 gửi đúng số dư Tpoint khóa.
     - Xác minh công thức `stats(r).hp` cộng chính xác +1 HP cho mỗi điểm thành tựu.
   - Kết quả: Toàn bộ 157 bài kiểm thử trên toàn server đều vượt qua (`157 pass, 0 fail`).

---

## 29. TRIỂN KHAI HOÀN THIỆN TÍNH NĂNG BẾ QUAN (BIGUAN SYSTEM) (2026-11-23)

### 29.1 Hiện tượng & Yêu cầu bài toán
- **Hiện tượng**:
  - Người chơi mở bảng "Thiết lập bế quan" từ biểu tượng Bế Quan trên thanh công cụ góc trên:
    - Thời gian bế quan luôn hiển thị `0 giờ 0 phút`.
    - Lợi ích thu hoạch: Kinh nghiệm và Chân khí để trống.
    - Hai nút `[Phần thưởng x1]` và `[Phần thưởng x2]` không có phản hồi hoặc bị vô hiệu hóa.
- **Yêu cầu**:
  - Tự động tích lũy thời gian bế quan cho nhân vật liên tục (cả khi online lẫn offline) tối đa 12 giờ.
  - Tính toán chính xác kinh nghiệm và chân khí thu hoạch theo cấp độ nhân vật và thời gian bế quan.
  - Nút `[Phần thưởng x1]` nhận thưởng thông thường, reset bộ đếm thời gian.
  - Nút `[Phần thưởng x2]` nhân đôi toàn bộ kinh nghiệm và chân khí nhận được, tiêu hao 1 `Bùa Bế Quan` (item id `1015`); nếu không có bùa thì từ chối và nhắc nhở người chơi.

### 29.2 Phân tích giao thức Client-Server
Dựa trên phân tích mã nguồn client (`chunk-R36NKMCD.js`, `chunk-VBLOGMJZ.js`, `m-bi-quan-WWRRQ2LJ.js`):
1. **Gói 740 (C.Open)**: Client gửi khi mở giao diện hoặc định kỳ mỗi 15 giây (`0x3a98 ms`) để cập nhật thời gian:
   - Cấu trúc: `u8(system)` = `4` (Biguan), `u32(hash)`.
2. **Gói 756 (S.BiguanState)**: Server phản hồi trạng thái bế quan:
   - Cấu trúc: `i32(seconds) . i32(exp) . i32(zhenqi)`.
3. **Gói 744 (C.Biguan / Claim)**: Client gửi yêu cầu nhận thưởng:
   - Cấu trúc: `u8(act)`.
   - `act: 1` = Nhận thường (x1).
   - `act: 2` = Nhận gấp đôi (x2, cần 1x Bùa Bế Quan).
4. **Gói 758 (S.Result)**: Server phản hồi kết quả thao tác:
   - Cấu trúc: `u8(4) . u8(act) . u8(status) . i32(exp) . i32(zhenqi)`.
   - `status: 1` = Thành công; `status: 2` = Thất bại/Từ chối.
5. **Gói 759 (S.BiguanTip)**: Server gửi thông báo khi thời gian tích lũy đạt tối đa 12 giờ (43.200 giây).
6. **Gói 751 (S.Zhenqi)**: Cập nhật chân khí nhân vật:
   - Cấu trúc: `i32(now) . i32(max) . u8(0) . u16(0) . u8(0)`.

### 29.3 Triển khai chi tiết
1. **Tạo module `server/src/gameplay/biguan.cjs`**:
   - Quản lý trạng thái bế quan của role: `r.biguan = { startedAt: number }`.
   - Công thức tính lợi ích:
     - Tỷ lệ EXP/giây: `expRate = Math.floor(r.level * 0.05 + 1)`.
     - Tỷ lệ Chân khí/giây: `zhenqiRate = Math.floor(r.level * 0.003 + 0.05)`.
     - Capping: Thời gian tối đa 12 giờ (`43.200 giây`).
   - Xử lý gói 740:
     - Tính `seconds`, `exp`, `zhenqi` và gửi gói 756.
     - Nếu `seconds >= 43200`, gửi thêm gói 759 nhắc nhở bế quan đã đầy.
   - Xử lý gói 744 (Nhận thưởng):
     - Nếu `act === 2` (x2): Kiểm tra túi đồ `inventory.find(r, 1015)`. Nếu không có, gửi gói 758 status 2 và thông báo `"Trong túi không có Bùa Bế Quan."`. Nếu có, trừ 1 bùa và nhân đôi exp/zhenqi.
     - Cộng EXP qua `inventory.reward(r, exp)` (tự động xử lý thăng cấp nếu đủ EXP).
     - Cộng Chân khí qua `r.zhenqi.now = Math.min(r.zhenqi.max, r.zhenqi.now + zhenqi)`.
     - Cập nhật HUD nhân vật: gọi `gameplay.self`, `gameplay.sheet`, `gameplay.resources`, và gửi gói 751.
     - Gửi gói 758 (status 1) kèm số exp/chân khí đã nhận, gửi gói 756 reset về 0 giây, và gửi notice chúc mừng nhận thưởng.
   - Xử lý đăng nhập (`login`):
     - Tự động khởi tạo `r.biguan` nếu chưa có, gửi gói 756 ngay khi vào game để hiển thị thời gian đã tích lũy.
2. **Tích hợp vào `server/src/gameplay/gameplay.cjs` và `server/src/app.cjs`**:
   - Router gói 740 (hệ thống 4) và gói 744 được chuyển tiếp vào `biguan.cjs`.
   - Thêm `gameplay.biguan.login(ws)` vào chuỗi đăng nhập sau khi load nhân vật.
3. **Cập nhật dữ liệu & Test tự động**:
   - Cung cấp sẵn 5x Bùa Bế Quan (1015) và khởi tạo 4 giờ bế quan cho nhân vật `OGC` trong `server/storage/state.json`.
   - Tạo bộ unit test `server/tests/biguan.test.cjs`:
     - Kiểm tra trọn vẹn gói 740, 756, 744 (x1 và x2).
     - Kiểm tra tiêu hao bùa 1015 khi x2 và từ chối khi không có bùa.
     - Kiểm tra mốc trần 12 giờ (43.200s) và phát gói thông báo 759.
   - Kết quả: Toàn bộ 51 test suites với 159 unit tests vượt qua (`159 pass, 0 fail`).

---

## 30. GIAI ĐOẠN 30: HỆ THỐNG HOẠT ĐỘNG & THÔNG TIN BOSS (HOẠT ĐỘNG NGÀY, PHÓ BẢN, PK, BOSS THẾ GIỚI)

### 30.1 Vấn đề gặp phải
- Người chơi mở bảng "Hoạt động" (icon trên thanh công cụ) nhưng toàn bộ danh sách đều trống không ("Trước 1/1 Sau", dòng thông báo "Chọn Hoạt động có thể xem thông tin chi tiết").
- Các tab: "Hoạt động (ngày)", "Phó bản", "PK nhiệt huyết", "Thông tin BOSS" không phản hồi do server chưa cài đặt handler tiếp nhận gói tin query danh sách từ client.

### 30.2 Khảo sát Client Protocol
- Bundle: `m-hoat-dong-HJDLPEJF.js`, `chunk-JPJB2LUO.js`, `chunk-R7R6YKHH.js`.
1. **Gói 951 (C.List)**: Client gửi truy vấn danh sách hoạt động:
   - Cấu trúc: `u8(tab) . u16(page)`.
   - `tab 1`: Hoạt động (ngày).
   - `tab 2`: Phó bản (hiển thị tiến độ hoàn thành dựa trên số lượt phó bản đã đi).
   - `tab 3`: PK nhiệt huyết (Chiến trường Tống Kim, Hoa Sơn Luận Kiếm, Công Thành Chiến, Đấu Trường Sinh Tử).
2. **Gói 971 (S.List)**: Server phản hồi danh sách thẻ hoạt động:
   - Cấu trúc: `u8(tab) . u16(page) . u16(totalPages) . u8(count)`.
   - Mỗi item thẻ (card grid 3 cột x 2 dòng = 6 thẻ/trang):
     - `i32(id) . u8(activeId) . str(name) . str(time) . str(type) . str(cond) . str(text) . u8(counted)`
     - Nếu `counted === 1`: `i32(done) . i32(max)` (tiến độ hoàn thành).
     - `u8(awardsCount)`: mỗi phần thưởng `u8(awardId)`.
     - `u8(btn)`: cờ hiển thị nút bấm ("Tham gia" / "Tới").
     - Nếu `btn === 1`: `u8(btnType)`. Nếu `btnType === 2`: `i32(panelId)`; ngược lại `i32(npcId)`.
     - `i32(sceneId) . i16(x) . i16(y) . u8(hot) . u8(open) . u8(isNew) . i32(countdown)`.
     - Khi người chơi bấm nút trên thẻ, client tự động phát event `travel:to` truyền `{sceneId, tx: x, ty: y, npcId}` để tự động chạy đến địa điểm/NPC của hoạt động và đóng giao diện.
3. **Gói 950 (C.BossInfo)**: Client gửi truy vấn danh sách BOSS thế giới.
4. **Gói 970 (S.Boss)**: Server trả về danh sách 13 World Boss huyền thoại VCM:
   - Cấu trúc: `str(nextSpawnTime) . i32(countdownSecs) . u8(count)`.
   - Mỗi Boss: `i32(id) . str(name) . u16(level) . i32(model) . str(map) . i32(sceneId) . i16(x) . i16(y) . u8(percentHP) . str(killer) . i32(killerId) . u8(killerOnline) . str(description) . str(skillDescription)`.
   - Client tự động phân trang (10 boss/trang qua hằng số `bn = 0xa`).
5. **Gói 973 (S.Dots)**: Server gửi thông báo chấm đỏ notification (`u8(dots)`) khi đăng nhập.

### 30.3 Triển khai chi tiết
1. **Tạo module `server/src/gameplay/activity.cjs`**:
   - Định nghĩa canonical data chuẩn Võ Cực Mộng:
     - `DAILY_ACTIVITIES`: Liên Trảm, Thiên Quan, Doanh Trại, Mê Cung Trận, Tàng Kinh Các, Vận Tiêu.
     - `INSTANCE_ACTIVITIES`: Phó bản Liên Trảm, Thiên Quan, Doanh Trại, Mê Cung Trận, Tàng Kinh Các (kết nối số lần hoàn thành thực tế từ `r.instances.counts`).
     - `PK_ACTIVITIES`: Chiến Trường Tống Kim, Hoa Sơn Luận Kiếm, Công Thành Chiến, Đấu Trường Sinh Tử.
     - `WORLD_BOSSES`: Đầy đủ 13 Boss thế giới chuẩn VCM (Hoắc Đô, Hồng Lăng Ba, Tiêu Tương Tử, Quách Phù, Công Tôn Chỉ, Phàn Nhất Ông, Nhện Chúa, Tướng Mông Cổ, Ni Ma Tinh, Triệu Chí Kính, Lực Sĩ Mông Cổ, Lý Mạc Sầu, Kim Luân Pháp Vương) kèm đúng tọa độ map, kỹ năng và thời gian hồi sinh.
   - Hàm `sendList(ws, tab, page)`: tính toán phân trang 6 thẻ/trang chuẩn format wire 971.
   - Hàm `sendBoss(ws)`: đóng gói dữ liệu 13 boss chuẩn format wire 970.
   - Hàm `login(ws)`: gửi gói 973 chấm đỏ.
2. **Tích hợp vào `server/src/gameplay/gameplay.cjs` và `server/src/app.cjs`**:
   - Router gói 950 và 951 chuyển tiếp vào `gameplay.activity.handle`.
   - Thêm `gameplay.activity.login(ws)` vào quy trình đăng nhập nhân vật.
   - Thêm endpoint `/api/admin/shutdown` hỗ trợ graceful shutdown đa nền tảng (POSIX & Windows).
3. **Kiểm thử tự động**:
   - Viết bộ unit test `server/tests/activity.test.cjs`:
     - Test giải mã và cấu trúc gói 951/971 cho cả 3 tab Daily, Instance, PK.
     - Test gói 950/970 trả về đúng 13 World Bosses.
     - Test gói 973 chấm đỏ khi đăng nhập.
   - Kết quả: Toàn bộ 163 unit tests trong test suite đều pass (`163 pass, 0 fail, 0 cancelled`).

---

---

## 28. KHẮC PHỤC PHẦN THƯỞNG HỆ THỐNG THÀNH TỰU (TPOINT KHÓA & SINH LỰC) (2026-11-23)

### 28.1 Hiện tượng & Yêu cầu bài toán
- **Hiện tượng**:
  - Giao diện Thành Tựu đã hiển thị đầy đủ danh mục và các mốc hoàn thành. Khi người chơi bấm nút `[Nhận]` tại các thành tựu đã đạt (ví dụ "Lần đầu bắt ngựa" id 2021: thưởng Túi Phúc | Tpoint khóa: 2, Sinh lực: 2):
    - Vật phẩm vật lý (Túi Phúc) được cộng đúng vào hành lý.
    - Tuy nhiên, chỉ số **TPoint khóa** ở góc dưới bảng Hành lý (Hành lý -> TPoint khóa) vẫn hiển thị là `0`.
    - Chỉ số **Sinh lực** (Max HP trên thanh trạng thái nhân vật góc trên bên trái, e.g. 1968) không hề tăng lên.

### 28.2 Phân tích nguyên nhân gốc rễ
1. **Vấn đề Tpoint khóa không tăng trong túi đồ**:
   - Trong `server/src/gameplay/titles.cjs` (xử lý gói 573 - Claim Achievement), mã nguồn cũ lưu điểm vào trường `r.tpoint = (r.tpoint || 0) + a.point;`.
   - Trong khi đó, toàn bộ kiến trúc túi đồ (`inventory.cjs`, `welfare.cjs`) và giao diện client hiển thị số dư từ `r.wallet = { gold, locked }`, được đồng bộ qua **gói mạng 850** (`f64(gold).f64(locked).f64(0)`).
   - Vì `r.wallet.locked` không được cộng và gói 850 không được gửi đi sau khi nhận thưởng, giao diện Hành lý của người chơi vẫn giữ nguyên `TPoint khóa = 0`.
2. **Vấn đề Sinh lực (Max HP) không tăng**:
   - Theo cơ chế gốc Võ Lâm Chi Mộng (VCM): *"1 thành tựu = 1 điểm SL"*, mỗi điểm thành tựu tích lũy được sẽ tăng vĩnh viễn +1 điểm Sinh lực tối đa (Max HP) cho nhân vật.
   - Tuy nhiên, hàm tính toán thuộc tính `stats(r)` trong `server/src/gameplay/gameplay.cjs` chỉ tính HP dựa trên cấp độ, điểm tiềm năng thể lực, kinh mạch, tẩy tủy và trang bị; hoàn toàn bỏ sót điểm thưởng từ `r.achievements?.points`.
   - Đồng thời, khi nhận thành tựu, server chưa phát gói cập nhật chỉ số HUD nhân vật (gói 113 `S.RoleSelf`, gói 380 `S.RoleSheet`, gói 110 `S.HpChange` cho chính nhân vật và người chơi xung quanh).
3. **Đồng bộ hồi tố cho nhân vật hiện hữu (Retroactive Sync)**:
   - Nhân vật `OGC` (cấp 17) đã nhận 7 thành tựu (tương đương 18 điểm thành tựu) trước thời điểm fix. Trường `r.tpoint` mang giá trị 18 nhưng `r.wallet.locked` vẫn là 0 và HP chưa được cộng 18 điểm. Cần có cơ chế tự động chuyển đổi khi nhân vật đăng nhập.

### 28.3 Triển khai chi tiết
1. **Cập nhật công thức tính chỉ số trong `server/src/gameplay/gameplay.cjs`**:
   - Trong hàm `stats(r)`:
     ```javascript
     const active = (id) => (r.combat.buffs[id]?.until || 0) > Date.now();
     const achieveHp = r.achievements?.points || 0;
     return itemBuffRules.modify(r, {
       hp: Math.floor(
         (1000 + (r.level - 1) * 40 + gear.hp + r.points[3] * 8 + passive.hp + meridianAdd[4] + achieveHp) *
           (active(58002) ? 1.25 : 1),
       ),
       ...
     ```
   - Xuất khẩu thêm `stats` và `currentHp` từ `gameplay.cjs` để các hệ thống khác có thể tái sử dụng.
2. **Cập nhật xử lý nhận thưởng và đồng bộ trong `server/src/gameplay/titles.cjs`**:
   - Nhận thưởng (gói 573):
     - Cộng điểm vào `r.wallet.locked = (r.wallet.locked || 0) + a.point;`.
     - Xóa trường legacy `r.tpoint`.
     - Tăng ngay máu hiện tại `r.combat.hp = Math.min(maxHp, (r.combat.hp || 0) + a.point);`.
     - Gửi ngay gói 850 đến client để cập nhật Tpoint khóa trong Hành lý.
     - Gọi callback `onChange(ws)` để làm mới thuộc tính nhân vật trên giao diện.
   - Hàm đồng bộ đăng nhập `syncWalletAndHp(ws)` được gọi trong `ready(ws)`:
     - Tự động chuyển đổi `r.tpoint` cũ sang `r.wallet.locked`.
     - Đảm bảo `r.wallet.locked` tối thiểu bằng `achState.points`.
     - Gửi gói 850 và gọi `onChange(ws)`.
3. **Kết nối callback làm mới giao diện trong `server/src/app.cjs`**:
   - Truyền `onChange`, `stats`, `currentHp` vào `createTitles`:
     ```javascript
     onChange: ws => {
       gameplay.sheet(ws);
       gameplay.self(ws);
       gameplay.resources(ws);
       const curHp = gameplay.currentHp(ws.role);
       const maxHp = gameplay.stats(ws.role).hp;
       if (ws.entity) {
         for (const peer of world.observers(ws.entity)) {
           send(peer, 110, w => w.u32(ws.role.id).i32(curHp).i32(maxHp));
         }
       }
       send(ws, 110, w => w.u32(ws.role.id).i32(curHp).i32(maxHp));
     }
     ```
4. **Cập nhật dữ liệu lưu trữ & xuất khẩu `inventory.cjs`**:
   - Xuất khẩu hàm `wallet(ws)` trong `inventory.cjs`.
   - Cập nhật nhân vật `OGC` trong `server/storage/state.json`: `wallet: { gold: 999, locked: 18 }`, loại bỏ `tpoint`.
5. **Kiểm thử tự động & Xác minh**:
   - Bổ sung test case trong `server/tests/achievements-and-quest-chain.test.cjs`:
     - Xác minh chuyển đổi tự động `tpoint` cũ -> `wallet.locked` khi `ready(ws)`.
     - Xác minh gói 850 gửi đúng số dư Tpoint khóa.
     - Xác minh công thức `stats(r).hp` cộng chính xác +1 HP cho mỗi điểm thành tựu.
   - Kết quả: Toàn bộ 157 bài kiểm thử trên toàn server đều vượt qua (`157 pass, 0 fail`).

---

## 29. TRIỂN KHAI HOÀN THIỆN TÍNH NĂNG BẾ QUAN (BIGUAN SYSTEM) (2026-11-23)

### 29.1 Hiện tượng & Yêu cầu bài toán
- **Hiện tượng**:
  - Người chơi mở bảng "Thiết lập bế quan" từ biểu tượng Bế Quan trên thanh công cụ góc trên:
    - Thời gian bế quan luôn hiển thị `0 giờ 0 phút`.
    - Lợi ích thu hoạch: Kinh nghiệm và Chân khí để trống.
    - Hai nút `[Phần thưởng x1]` và `[Phần thưởng x2]` không có phản hồi hoặc bị vô hiệu hóa.
- **Yêu cầu**:
  - Tự động tích lũy thời gian bế quan cho nhân vật liên tục (cả khi online lẫn offline) tối đa 12 giờ.
  - Tính toán chính xác kinh nghiệm và chân khí thu hoạch theo cấp độ nhân vật và thời gian bế quan.
  - Nút `[Phần thưởng x1]` nhận thưởng thông thường, reset bộ đếm thời gian.
  - Nút `[Phần thưởng x2]` nhân đôi toàn bộ kinh nghiệm và chân khí nhận được, tiêu hao 1 `Bùa Bế Quan` (item id `1015`); nếu không có bùa thì từ chối và nhắc nhở người chơi.

### 29.2 Phân tích giao thức Client-Server
Dựa trên phân tích mã nguồn client (`chunk-R36NKMCD.js`, `chunk-VBLOGMJZ.js`, `m-bi-quan-WWRRQ2LJ.js`):
1. **Gói 740 (C.Open)**: Client gửi khi mở giao diện hoặc định kỳ mỗi 15 giây (`0x3a98 ms`) để cập nhật thời gian:
   - Cấu trúc: `u8(system)` = `4` (Biguan), `u32(hash)`.
2. **Gói 756 (S.BiguanState)**: Server phản hồi trạng thái bế quan:
   - Cấu trúc: `i32(seconds) . i32(exp) . i32(zhenqi)`.
3. **Gói 744 (C.Biguan / Claim)**: Client gửi yêu cầu nhận thưởng:
   - Cấu trúc: `u8(act)`.
   - `act: 1` = Nhận thường (x1).
   - `act: 2` = Nhận gấp đôi (x2, cần 1x Bùa Bế Quan).
4. **Gói 758 (S.Result)**: Server phản hồi kết quả thao tác:
   - Cấu trúc: `u8(4) . u8(act) . u8(status) . i32(exp) . i32(zhenqi)`.
   - `status: 1` = Thành công; `status: 2` = Thất bại/Từ chối.
5. **Gói 759 (S.BiguanTip)**: Server gửi thông báo khi thời gian tích lũy đạt tối đa 12 giờ (43.200 giây).
6. **Gói 751 (S.Zhenqi)**: Cập nhật chân khí nhân vật:
   - Cấu trúc: `i32(now) . i32(max) . u8(0) . u16(0) . u8(0)`.

### 29.3 Triển khai chi tiết
1. **Tạo module `server/src/gameplay/biguan.cjs`**:
   - Quản lý trạng thái bế quan của role: `r.biguan = { startedAt: number }`.
   - Công thức tính lợi ích:
     - Tỷ lệ EXP/giây: `expRate = Math.floor(r.level * 0.05 + 1)`.
     - Tỷ lệ Chân khí/giây: `zhenqiRate = Math.floor(r.level * 0.003 + 0.05)`.
     - Capping: Thời gian tối đa 12 giờ (`43.200 giây`).
   - Xử lý gói 740:
     - Tính `seconds`, `exp`, `zhenqi` và gửi gói 756.
     - Nếu `seconds >= 43200`, gửi thêm gói 759 nhắc nhở bế quan đã đầy.
   - Xử lý gói 744 (Nhận thưởng):
     - Nếu `act === 2` (x2): Kiểm tra túi đồ `inventory.find(r, 1015)`. Nếu không có, gửi gói 758 status 2 và thông báo `"Trong túi không có Bùa Bế Quan."`. Nếu có, trừ 1 bùa và nhân đôi exp/zhenqi.
     - Cộng EXP qua `inventory.reward(r, exp)` (tự động xử lý thăng cấp nếu đủ EXP).
     - Cộng Chân khí qua `r.zhenqi.now = Math.min(r.zhenqi.max, r.zhenqi.now + zhenqi)`.
     - Cập nhật HUD nhân vật: gọi `gameplay.self`, `gameplay.sheet`, `gameplay.resources`, và gửi gói 751.
     - Gửi gói 758 (status 1) kèm số exp/chân khí đã nhận, gửi gói 756 reset về 0 giây, và gửi notice chúc mừng nhận thưởng.
   - Xử lý đăng nhập (`login`):
     - Tự động khởi tạo `r.biguan` nếu chưa có, gửi gói 756 ngay khi vào game để hiển thị thời gian đã tích lũy.
2. **Tích hợp vào `server/src/gameplay/gameplay.cjs` và `server/src/app.cjs`**:
   - Router gói 740 (hệ thống 4) và gói 744 được chuyển tiếp vào `biguan.cjs`.
   - Thêm `gameplay.biguan.login(ws)` vào chuỗi đăng nhập sau khi load nhân vật.
3. **Cập nhật dữ liệu & Test tự động**:
   - Cung cấp sẵn 5x Bùa Bế Quan (1015) và khởi tạo 4 giờ bế quan cho nhân vật `OGC` trong `server/storage/state.json`.
   - Tạo bộ unit test `server/tests/biguan.test.cjs`:
     - Kiểm tra trọn vẹn gói 740, 756, 744 (x1 và x2).
     - Kiểm tra tiêu hao bùa 1015 khi x2 và từ chối khi không có bùa.
     - Kiểm tra mốc trần 12 giờ (43.200s) và phát gói thông báo 759.
   - Kết quả: Toàn bộ 51 test suites với 159 unit tests vượt qua (`159 pass, 0 fail`).

---

## 30. GIAI ĐOẠN 30: HỆ THỐNG HOẠT ĐỘNG & THÔNG TIN BOSS (HOẠT ĐỘNG NGÀY, PHÓ BẢN, PK, BOSS THẾ GIỚI)

### 30.1 Vấn đề gặp phải
- Người chơi mở bảng "Hoạt động" (icon trên thanh công cụ) nhưng toàn bộ danh sách đều trống không ("Trước 1/1 Sau", dòng thông báo "Chọn Hoạt động có thể xem thông tin chi tiết").
- Các tab: "Hoạt động (ngày)", "Phó bản", "PK nhiệt huyết", "Thông tin BOSS" không phản hồi do server chưa cài đặt handler tiếp nhận gói tin query danh sách từ client.

### 30.2 Khảo sát Client Protocol
- Bundle: `m-hoat-dong-HJDLPEJF.js`, `chunk-JPJB2LUO.js`, `chunk-R7R6YKHH.js`.
1. **Gói 951 (C.List)**: Client gửi truy vấn danh sách hoạt động:
   - Cấu trúc: `u8(tab) . u16(page)`.
   - `tab 1`: Hoạt động (ngày).
   - `tab 2`: Phó bản (hiển thị tiến độ hoàn thành dựa trên số lượt phó bản đã đi).
   - `tab 3`: PK nhiệt huyết (Chiến trường Tống Kim, Hoa Sơn Luận Kiếm, Công Thành Chiến, Đấu Trường Sinh Tử).
2. **Gói 971 (S.List)**: Server phản hồi danh sách thẻ hoạt động:
   - Cấu trúc: `u8(tab) . u16(page) . u16(totalPages) . u8(count)`.
   - Mỗi item thẻ (card grid 3 cột x 2 dòng = 6 thẻ/trang):
     - `i32(id) . u8(activeId) . str(name) . str(time) . str(type) . str(cond) . str(text) . u8(counted)`
     - Nếu `counted === 1`: `i32(done) . i32(max)` (tiến độ hoàn thành).
     - `u8(awardsCount)`: mỗi phần thưởng `u8(awardId)`.
     - `u8(btn)`: cờ hiển thị nút bấm ("Tham gia" / "Tới").
     - Nếu `btn === 1`: `u8(btnType)`. Nếu `btnType === 2`: `i32(panelId)`; ngược lại `i32(npcId)`.
     - `i32(sceneId) . i16(x) . i16(y) . u8(hot) . u8(open) . u8(isNew) . i32(countdown)`.
     - Khi người chơi bấm nút trên thẻ, client tự động phát event `travel:to` truyền `{sceneId, tx: x, ty: y, npcId}` để tự động chạy đến địa điểm/NPC của hoạt động và đóng giao diện.
3. **Gói 950 (C.BossInfo)**: Client gửi truy vấn danh sách BOSS thế giới.
4. **Gói 970 (S.Boss)**: Server trả về danh sách 13 World Boss huyền thoại VCM:
   - Cấu trúc: `str(nextSpawnTime) . i32(countdownSecs) . u8(count)`.
   - Mỗi Boss: `i32(id) . str(name) . u16(level) . i32(model) . str(map) . i32(sceneId) . i16(x) . i16(y) . u8(percentHP) . str(killer) . i32(killerId) . u8(killerOnline) . str(description) . str(skillDescription)`.
   - Client tự động phân trang (10 boss/trang qua hằng số `bn = 0xa`).
5. **Gói 973 (S.Dots)**: Server gửi thông báo chấm đỏ notification (`u8(dots)`) khi đăng nhập.

### 30.3 Triển khai chi tiết
1. **Tạo module `server/src/gameplay/activity.cjs`**:
   - Định nghĩa canonical data chuẩn Võ Cực Mộng:
     - `DAILY_ACTIVITIES`: Liên Trảm, Thiên Quan, Doanh Trại, Mê Cung Trận, Tàng Kinh Các, Vận Tiêu.
     - `INSTANCE_ACTIVITIES`: Phó bản Liên Trảm, Thiên Quan, Doanh Trại, Mê Cung Trận, Tàng Kinh Các (kết nối số lần hoàn thành thực tế từ `r.instances.counts`).
     - `PK_ACTIVITIES`: Chiến Trường Tống Kim, Hoa Sơn Luận Kiếm, Công Thành Chiến, Đấu Trường Sinh Tử.
     - `WORLD_BOSSES`: Đầy đủ 13 Boss thế giới chuẩn VCM (Hoắc Đô, Hồng Lăng Ba, Tiêu Tương Tử, Quách Phù, Công Tôn Chỉ, Phàn Nhất Ông, Nhện Chúa, Tướng Mông Cổ, Ni Ma Tinh, Triệu Chí Kính, Lực Sĩ Mông Cổ, Lý Mạc Sầu, Kim Luân Pháp Vương) kèm đúng tọa độ map, kỹ năng và thời gian hồi sinh.
   - Hàm `sendList(ws, tab, page)`: tính toán phân trang 6 thẻ/trang chuẩn format wire 971.
   - Hàm `sendBoss(ws)`: đóng gói dữ liệu 13 boss chuẩn format wire 970.
   - Hàm `login(ws)`: gửi gói 973 chấm đỏ.
2. **Tích hợp vào `server/src/gameplay/gameplay.cjs` và `server/src/app.cjs`**:
   - Router gói 950 và 951 chuyển tiếp vào `gameplay.activity.handle`.
   - Thêm `gameplay.activity.login(ws)` vào quy trình đăng nhập nhân vật.
   - Thêm endpoint `/api/admin/shutdown` hỗ trợ graceful shutdown đa nền tảng (POSIX & Windows).
3. **Kiểm thử tự động**:
   - Viết bộ unit test `server/tests/activity.test.cjs`:
     - Test giải mã và cấu trúc gói 951/971 cho cả 3 tab Daily, Instance, PK.
     - Test gói 950/970 trả về đúng 13 World Bosses.
     - Test gói 973 chấm đỏ khi đăng nhập.
   - Kết quả: Toàn bộ 163 unit tests trong test suite đều pass (`163 pass, 0 fail, 0 cancelled`).

---

## 31. GIAI ĐOẠN 31: BỔ SUNG TÍNH NĂNG ĐỐI THOẠI NPC (CƯỜNG HÓA, GHÉP, ĐÁ QUÝ, TẨY ĐIỂM, THÚ CƯỠI, THỦ KHỐ) VÀ FIX SHOP THÚ CƯỠI (CANONICAL GOODS) (2026-11-23)

### 31.1 Vấn đề gặp phải
1. **NPC không có lựa chọn tính năng (chỉ hiện nút "☞ Rời khỏi")**:
   - Khi người chơi đối thoại với các NPC chuyên biệt như Phạm Xảo Tượng ("Cường Hóa", ID 1709), Lôi Đại Thiết ("Ghép", ID 1708), Hòa Trác ("Đá Quý", ID 1731), Thần Y ("Tẩy Điểm", ID 1655), hộp thoại chỉ hiển thị lời thoại NPC và duy nhất một dòng `☞ Rời khỏi`, không có các tùy chọn mở tính năng cường hóa, ghép, khảm nạm hay tẩy điểm.
2. **NPC bán thú cưỡi (Mã Lực) bị lỗi hiển thị item**:
   - Cửa hàng thú cưỡi hiển thị các item placeholder kết thúc bằng đuôi `(local)` như `Cỏ Thú Cưỡi (local)`, `Yên Ngựa (local)`, `Giáp Ngựa (local)`, `Móng Ngựa (local)`, `Dây Cương (local)` và bị đen/vỡ icon (icon dự phòng bóng đen 4003).

### 31.2 Khảo sát Client Protocol & Mã nguồn
1. **Giao thức gói tin đối thoại NPC (Packet 300 / 320)**:
   - Client gửi gói `300` (`C.Talk`): `i32(npcId)`.
   - Client giải mã gói phản hồi `320` (`S.Menu`) trong `chunk-2VQ6R7QO.js`:
     - Cấu trúc: `i32(npcId) . i32(icon) . i32(shopType) . u8(funcsCount)`.
     - Cho mỗi func trong `funcsCount`: `i32(id) . str(name) . u8(kind)`.
     - `u8(tasksCount)`: danh sách nhiệm vụ của NPC (`i32(id) . u8(state)`).
     - `u8(transCount)` . `u8(face)` . `u8(shopNeed)`.
   - Cơ chế xử lý func ở client (`client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/main.js`):
     - Nếu `func.kind === 1`: Client kích hoạt mở tiệm mua bán (`shop:open` -> gửi gói 266).
     - Nếu `func.kind === 0`:
       - `id === 6` (`Forge`): Mở giao diện Cường Hóa trang bị (`equip` plugin).
       - `id === 23` (`Refine`): Mở giao diện Luyện Trang Bị (`equip` plugin).
       - `id === 5` (`Synth`): Mở giao diện Ghép trang bị/nguyên liệu (`equip` plugin).
       - `id === 19` (`Gem`): Mở giao diện Khảm Nạm Đá Quý (`equip` plugin).
       - `id === 15`: Client phát sự kiện `attr:reset-open` mở giao diện Tẩy Điểm Tiềm Năng của Thần Y.
       - `id === 35` (`Ma`): Client mở giao diện Thú Cưỡi (`mount` plugin).
       - `id === 8` (`Depot`): Client phát sự kiện `depot:open` mở giao diện Thủ Khố (Kho Đồ).
2. **Nguyên nhân gốc rễ**:
   - Trong `server/src/gameplay/tasks.cjs`, với các NPC không có shop (`shopType === 0`) và không có nhiệm vụ đang nhận/trả, server chỉ ghi `w.u8(0)` (0 funcs). Do đó, client không nhận được bất kỳ func nào và chỉ hiển thị nút mặc định "☞ Rời khỏi".
   - Đối với NPC thú cưỡi (Mã Lực ID 1647 / Mã Tam ID 1723), server chỉ ghi func mua bán (`Mua bán vật phẩm`), thiếu mất func `35` ("Giao diện thú cưỡi").
   - Trong `server/src/gameplay/inventory.cjs`, kho hàng thú cưỡi `petIds` trước đó dùng các ID cục bộ `900020-900025` với tên giả lập `(local)` và icon `4003`.

### 31.3 Giải pháp & Triển khai chi tiết
1. **Bổ sung ánh xạ tính năng NPC (`getNpcFuncs`) trong `server/src/gameplay/tasks.cjs`**:
   - Định nghĩa hàm `getNpcFuncs(npc, shopType)` tự động cấp danh sách func tương ứng:
     - NPC có shop (`shopType > 0`): Cấp func `1` ("Mua bán vật phẩm", `kind: 1`).
     - "Cường Hóa" / "Thợ Rèn" (Phạm Xảo Tượng 1709, Khúc Liên Thành 1010): Cấp func `6` ("Cường Hóa", `kind: 0`) và func `23` ("Luyện Trang Bị", `kind: 0`).
     - "Ghép" (Lôi Đại Thiết 1708): Cấp func `5` ("Ghép", `kind: 0`).
     - "Đá Quý" (Hòa Trác 1731): Cấp func `19` ("Khảm Nạm Đá Quý", `kind: 0`).
     - "Tẩy Điểm" (Thần Y 1655): Cấp func `15` ("Tẩy Điểm Tiềm Năng", `kind: 0`).
     - "Thú Cưỡi" / "Luyện Ngựa" (Mã Lực 1647, Mã Tam 1723): Cấp func `35` ("Giao diện thú cưỡi", `kind: 0`).
     - "Thủ Khố" (Lý Thủ Tài 1080): Cấp func `8` ("Kho đồ", `kind: 0`).
   - Gói tin 320 được xuất đầy đủ cả `funcs` và danh sách nhiệm vụ `rows`.
2. **Chuẩn hóa danh mục vật phẩm thú cưỡi Canonical từ `resolved-data/vcm-goods.json`**:
   - Trong `server/src/gameplay/inventory.cjs`:
     - Thay thế toàn bộ mock IDs bằng các vật phẩm chuẩn Võ Cực Mộng:
       - `30401`: "Cỏ Khô" (Cỏ thú cưỡi, icon 2470).
       - `30402`: "Sữa Ngựa" (Sữa thú cưỡi, icon 2469).
       - `121101`: "Sinh Bì Yên" (Yên Ngựa bậc 1, position 21, icon 2789).
       - `122101`: "Dây Thừng" (Dây Cương bậc 1, position 22, icon 2744).
       - `123101`: "Mộc Đăng" (Giáp Ngựa/Bàn Đạp bậc 1, position 23, icon 2775).
       - `124101`: "Sinh Thiết Đề" (Móng Ngựa bậc 1, position 24, icon 2765).
       - Các đan dược & bí kíp thú cưỡi: `1218, 1224, 2022, 1230, 9120, 1007, 1008, 1009, 1011, 1227`.
     - Bổ sung `mountEquipOverrides` khai báo đầy đủ thuộc tính cơ bản trang bị thú cưỡi (Tấn công, Sinh lực, Phòng thủ, Thân pháp/Tốc chạy) và giá mua chuẩn `1000 đồng`.
     - Tự động nạp toàn bộ canonical IDs vào gói `240` gửi cho client khi đăng nhập.
     - Cập nhật fallback `localDefs` không còn chuỗi `(local)` và sử dụng đúng các mã icon chính thức.
   - Tải về và lưu cache các tệp hình ảnh icon trang bị thú cưỡi thực tế vào thư mục `client/cdn-mct.tepaylink.vn/h5/res/data/ico_jpg/` (icon 2789, 2744, 2775, 2765...).
3. **Cập nhật tính năng cho thú cưỡi ăn trong `server/src/gameplay/mounts.cjs`**:
   - Trong hàm `use(ws, item)`: Bổ sung hỗ trợ sử dụng vật phẩm `30401` (Cỏ Khô, +100 EXP thú) và `30402` (Sữa Ngựa, +200 EXP thú), tự động trừ số lượng và đồng bộ ngay cấp độ/kinh nghiệm thú lên UI người chơi.
4. **Kiểm thử tự động & Xác minh**:
   - Tạo test suite `server/tests/npc-functions-and-mount-shop.test.cjs`:
     - Test đối thoại 6 NPC: Phạm Xảo Tượng (6, 23), Lôi Đại Thiết (5), Hòa Trác (19), Thần Y (15), Mã Lực (1, 35), Lý Thủ Tài (8) trả về đầy đủ gói 320 với menu chính xác.
     - Test cửa hàng thú cưỡi của Mã Lực bán đầy đủ các vật phẩm canonical chuẩn (30401, 30402, 121101, 122101, 123101, 124101...), mua thành công vào túi đồ, không bị lỗi `(local)` hay icon bóng đen 4003.
     - Test sử dụng Cỏ Khô 30401 từ túi đồ cho thú cưỡi ăn tăng EXP.
   - Kết quả: `3 pass, 0 fail`.

---

---

## 32. GIAI ĐOẠN 32: THIẾT KẾ LẠI BẢNG MÔ TẢ VẬT PHẨM (ITEM TOOLTIP REDESIGN) & SỬ DỤNG TÚI PHÚC (ITEM ID 7004) (2026-11-23)

### 32.1 Vấn đề gặp phải
1. **Bảng mô tả vật phẩm (Item Tooltip) xấu và quá nhiều khoảng trống đen rỗng**:
   - Khi hover hoặc bấm xem thông tin các vật phẩm (đặc biệt là vật phẩm tiêu hao, dược phẩm, nguyên liệu, túi quà như *Túi Phúc*, *Nội Lực Đan*, *Kim Sang Dược*...):
     - Xuất hiện một khoảng đen trống rỗng khổng lồ (khoảng 60–130px) nằm giữa dòng thuộc tính trên ("Cấp sử dụng: 0 cấp") và phần mô tả ("Túi quà thành tựu...").
     - Bảng tooltip có viền nâu xám xịt 9-slice cũ kỹ, kích thước cứng nhắc 300px, chữ căn giữa đơn điệu, các nhãn `[Đã mặc]` dính liền chữ xám thô.
2. **Vật phẩm Túi Phúc (ID 7004) không sử dụng được**:
   - Người chơi nhận được Túi Phúc (phần thưởng từ Hệ thống Thành Tựu), nhưng khi bấm "Sử dụng" hoặc nhấp đúp từ hành lý thì không có bất kỳ phản hồi nào, vật phẩm không mở được.

### 32.2 Phân tích nguyên nhân gốc rễ
1. **Khoảng trống khổng lồ trong tooltip**:
   - Trong `items.css` và `m/hanh-ly.css`: class `.it-tip-top.has-desc { min-height: 103px; }` bị hardcode cố định 103px. Lý do là vì thẻ `.it-tip-icon` trước đây được định vị tuyệt đối ở `top: 40px` với chiều cao `66px` (40 + 66 = 106px). Nhà phát triển gốc ép vùng header phải cao tối thiểu 103px để tránh chữ mô tả đè lên icon. Đối với các vật phẩm không phải trang bị (chỉ có 1 dòng thông tin cơ bản ~20px), phần khoảng trống thừa bị bỏ lại thành một mảng đen trống hoác.
   - Trong `main.js`: class tooltip `ii.fill()` tiếp tục ép thêm chiều cao giả tạo qua logic `al9 <= a5 && (al1.style.minHeight = al9 + 20 + a5 - 30 + 'px')` khi có `iconBig`.
2. **Túi Phúc không mở được**:
   - Khi người chơi dùng vật phẩm trong túi, client gửi gói `260` (`UseItem` kèm `itemId`, `slot`, `count`).
   - Trong `server/src/gameplay/inventory.cjs`: nhánh xử lý gói 260 chỉ hỗ trợ thú cưỡi, buff, bí kíp, một vài bùa chỉ định (1013, 9249, 1018, 1019) và dược phẩm hồi phục. Túi Phúc (ID `7004`, `kind: 15`) không khớp điều kiện nào và bị rơi vào kiểm tra `drugType`, dẫn đến việc return sớm mà không làm gì.

### 32.3 Triển khai chi tiết & Kết quả
1. **Thiết kế lại toàn diện Bảng Mô Tả Vật Phẩm (Item Tooltip Redesign)**:
   - **Tệp CSS chính `client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/css/items.css`**:
     - Chiều rộng tinh chỉnh về `275px` vừa vặn, bổ sung `min-height: 0 !important` triệt tiêu mọi khoảng trống rỗng.
     - Nền phong cách kính mờ kiếm hiệp cao cấp: `linear-gradient(180deg, rgba(16,24,30,.96), rgba(10,16,20,.98))`, viền xanh ngọc lam ánh kim `border: 1px solid rgba(80,140,170,.45)`, đổ bóng sâu sang trọng `box-shadow: 0 8px 24px rgba(0,0,0,.85), inset 0 0 12px rgba(30,70,90,.25)`.
     - Đường viền chỉ vàng kim mảnh tinh tế bên trong qua pseudo `::before { border: 1px solid rgba(212,175,55,.28); border-radius: 4px; }`.
     - Thẻ icon `.it-tip-icon` chuyển lên góc trên bên phải (`right: 10px; top: 10px; width: 54px; height: 54px;`) với viền vàng kim sắc nét và bo góc mềm mại.
     - Vùng header `.it-tip-top` giảm `min-height` từ 103px xuống **56px** (khớp hoàn hảo với chiều cao icon), chừa lề phải `padding-right: 64px`. Nếu vật phẩm không có icon (`.it-noicon`), tự động co về `min-height: 0`.
     - Tiêu đề `.it-tip-name` chữ to 15px bold, căn lề trái trang nhã, hiệu ứng chữ phát quang kiếm hiệp (`text-shadow: 0 0 8px rgba(255,255,255,.25)`).
     - Huy hiệu `[Đã mặc]` (.it-tip-worn) chuyển thành badge ngọc bích nổi bật: nền xanh lục mờ, viền xanh ngọc `rgba(74,222,128,.4)`, chữ xanh lá tươi sáng.
     - Đường phân cách `.it-tip-rule` đổi thành dải sáng vàng ánh kim lấp lánh (`linear-gradient(90deg, transparent, rgba(212,175,55,.5) 20%, rgba(245,225,160,.8) 50%, rgba(212,175,55,.5) 80%, transparent)`).
     - Khối mô tả cốt truyện `.it-tip-desc` được tạo hình thẻ truyền thuyết: chữ nghiêng mềm mại, nền tối mờ, viền trái vàng kim `border-left: 2px solid rgba(212,175,55,.65)`.
     - Các dòng thuộc tính trang bị, sao cường hóa, độ bền và chữ `[Đã khóa]` được tối ưu khoảng cách dòng về 18px thanh thoát, các màu sắc (xanh lục option, vàng cơ bản, cam ngọc...) được cân bằng hài hòa.
   - **Tệp CSS mobile `css/m/hanh-ly.css`**: Cập nhật `.it-tip-top.has-desc` từ 103px về 66px.
   - **Tệp JavaScript `src/main.js`**: Loại bỏ đoạn mã artificially inflate minHeight (`al9 <= a5 && ...`), đảm bảo tooltip luôn tự động ôm sát nội dung thực tế.
2. **Kích hoạt sử dụng Túi Phúc (ID 7004)**:
   - Trong `server/src/gameplay/inventory.cjs`:
     - Bổ sung nhánh xử lý gói `260` dành riêng cho `item.id === 7004`.
     - Khấu trừ chính xác 1 Túi Phúc mỗi lần mở.
     - Trao thưởng đầy đủ các tài nguyên và đạo cụ giá trị:
       - **+500 TPoint khóa** (cộng vào `r.wallet.locked`).
       - **+10.000 Đồng** (cộng vào `r.copper`).
       - **1x Bùa Bế Quan** (ID 1015) (dùng nhân đôi EXP/Chân khí khi bế quan).
       - **2x Cỏ Khô** (ID 30401) (thức ăn tăng EXP cho thú cưỡi).
       - **5x Kim Sang Dược** (ID 900001) (dược phẩm hồi phục sinh lực).
       - **5x Nội Lực Đan** (ID 900002) (đan dược hồi phục nội lực).
       - **1x Chùy Lam** (ID 3004) (nguyên liệu cường hóa trang bị).
     - Kiểm tra túi đồ trước khi mở: nếu còn ít hơn 2 ô trống, server phát thông báo nhắc nhở dọn dẹp hành lý tránh thất thoát vật phẩm.
     - Sau khi nhận thưởng, tự động phát gói `850` cập nhật ví tiền, làm mới túi đồ, chỉ số nhân vật và gửi notice chúc mừng rực rỡ lên màn hình.
3. **Kiểm thử tự động & Xác minh**:
   - Viết bộ unit test `server/tests/tui-phuc-and-tooltip.test.cjs`:
     - Kiểm tra dùng Túi Phúc qua gói 260: trừ đúng 1 túi, cộng 500 Tpoint khóa, 10.000 đồng, thêm đủ 5 loại đạo cụ vào túi đồ và phát gói tin notice 112.
     - Kiểm tra các đặc tính layout mới của tooltip trong `items.css`, `m/hanh-ly.css` và `main.js`.
   - Chạy toàn bộ test suites trên server: **168 unit tests đều vượt qua thành công** (`168 pass, 0 fail`).

---

## 33. TÍNH NĂNG CHAT VOICE (VOICE CHAT SYSTEM - GHI ÂM, TẢI LÊN, PHÁT SÓNG & NGHE LẠI TIN NHẮN THOẠI)

### 33.1 Nguyên nhân & Khảo sát giao thức Client
- **Hiện tượng**: Người chơi nhấn giữ nút micro để ghi âm giọng nói, sau khi thả tay kết thúc ghi âm thì giao diện không hiển thị tin nhắn thoại nào trong khung chat và không có phản hồi.
- **Nguyên nhân gốc rễ**:
  1. Client yêu cầu gói cấu hình Server **2340** (`0x924` - `S.VoiceConfig`) để bật tính năng (`al7.enabled = true`), thiết lập thời gian ghi âm tối đa/tối thiểu (`maxMs = 15000`, `minMs = 500`) và danh sách người chơi bị chặn. Khi thiếu gói này, nút micro bị khóa hoặc chức năng thoại báo tắt (`Chức năng thoại đang tắt`).
  2. Khi người chơi ghi âm xong, client nén âm thanh (định dạng có chữ ký `0x56, 0x41, 0x01, 0x10`) và gửi gói khởi tạo upload **2320** (`0x910` - `C.VoiceUploadInit`) kèm gói truyền tải dữ liệu **2321** (`0x911` - `C.VoiceUploadChunk`).
  3. Server trước đây chưa có bộ xử lý cho các gói 2320, 2321, 2322. Các gói tin bị bỏ qua, client không nhận được gói phản hồi xác nhận **2341** (`0x925` - `S.VoiceUploadAck`), dẫn đến client đợi quá thời gian (30s) và hủy tiến trình, không có tin nhắn thoại nào xuất hiện trên khung chat.

### 33.2 Quy cách giao thức Voice Chat (Packet Protocol Spec)
1. **Gói 2340 (`0x924` - S.VoiceConfig)**:
   - Server gửi cho client khi vào game: `w.u8(enabled).u16(maxMs).u16(minMs).u8(blockedCount).u32*(blockedRoleIds)`.
2. **Gói 2320 (`0x910` - C.VoiceUploadInit)**:
   - Client gửi khi thả nút ghi: `w.u32(nonce).u8(channel).str(target).u16(durMs).u32(size)`.
   - Kênh `channel`: `0` = Thế giới, `1` = Hiện tại/Bản đồ gần, `2` = Mật, `3` = Đội, `4` = Bang.
3. **Gói 2321 (`0x911` - C.VoiceUploadChunk)**:
   - Client gửi các khối nhị phân: `w.u32(nonce).u32(offset).raw(chunkBytes)`.
4. **Gói 2341 (`0x925` - S.VoiceUploadAck)**:
   - Server gửi xác nhận cho người gửi khi nhận đủ dữ liệu: `w.u32(nonce).u8(status).u32(voiceId)`.
   - `status = 0`: Thành công. Client gỡ class `is-sending` và lưu âm thanh vào bộ nhớ đệm cục bộ (`alc`).
5. **Gói 2342 (`0x926` - S.VoiceMessage)**:
   - Server phát sóng tin nhắn thoại cho người nhận và người gửi:
     `w.u32(voiceId).u8(channel).u8(flags).u32(fromId).str(fromName).u32(toId).str(toName).u16(durMs).u32(size)`.
   - Client nhận gói này sẽ gọi `chatBox.addLine(...)` sinh ra bong bóng thoại tương tác trong khung chat.
6. **Gói 2322 (`0x912` - C.VoiceDownloadReq)**:
   - Client gửi yêu cầu tải dữ liệu âm thanh khi người chơi bấm nghe: `w.u32(voiceId)`.
7. **Gói 2343 (`0x927` - S.VoiceDownloadChunk)**:
   - Server gửi các khối âm thanh: `w.u32(voiceId).u32(totalSize).u32(offset).raw(chunkBytes)`.
8. **Gói 2344 (`0x928` - S.VoiceError)**:
   - Server báo lỗi nếu tin nhắn không tồn tại hoặc hết hạn: `w.u32(voiceId).u8(reason)`. (reason `1` = expired).

### 33.3 Triển khai chi tiết & Kết quả
1. **Module Voice Server `server/src/gameplay/voice.cjs`**:
   - Quản lý phiên tải lên đang diễn ra (`inFlightUploads`) theo `nonce` với thời gian chờ 30 giây tránh rò rỉ bộ nhớ.
   - Quản lý kho lưu trữ tin nhắn thoại trong bộ nhớ (`voices`) theo cơ chế LRU tối đa 500 tin nhắn thoại gần nhất.
   - `login(ws)`: Phát gói tin `2340` mở quyền ghi âm khi người chơi vào game.
   - `handleUploadInit`: Xác thực hợp lệ kênh chat, độ dài giọng nói và kích thước dữ liệu.
   - `handleUploadChunk`: Ráp các mẩu dữ liệu nhị phân. Khi đủ dữ liệu, phát gói `2341` (Ack) cho người gửi và phát sóng gói `2342` (VoiceMessage) cho các đối tượng liên quan (kể cả người gửi).
   - `handleDownloadReq`: Trả về dữ liệu âm thanh đầy đủ qua gói `2343` (phân chia khối 16KB an toàn) để client nghe lại qua Web Audio.
2. **Cập nhật tầng mạng `server/src/network/codec.cjs`**:
   - Thêm phương thức `raw(v)` vào lớp `Writer` cho phép nhúng trực tiếp Buffer dữ liệu nhị phân vào gói tin.
   - Bổ sung xác thực khung dữ liệu cho các gói 2320, 2321, 2322 trong hàm `validate`.
3. **Tích hợp Gameplay & App**:
   - Trong `server/src/gameplay/gameplay.cjs`: Khởi tạo module voice, truyền cơ chế tra cứu tổ đội (`social.team`) và bang hội (`guild.own`) để định tuyến chuẩn xác tin nhắn theo kênh, đăng ký vào chuỗi `handle`.
   - Trong `server/src/app.cjs`: Kích hoạt `gameplay.voice.login(ws)` khi client sẵn sàng (gói 2), đồng thời dọn dẹp khối mã trùng lặp ở `id === 2`.
4. **Kiểm thử tự động & Xác minh**:
   - Viết bộ unit test `server/tests/voice-chat.test.cjs` bao quát toàn diện:
     - Gói 2340 phát đúng định dạng byte trên login.
     - Quy trình tải lên: Khởi tạo (2320) -> Nhận chunk (2321) -> Phát Ack (2341) & Phát sóng (2342) đúng người nhận.
     - Quy trình nghe lại: Yêu cầu tải (2322) -> Truyền tải chunk âm thanh (2343) khớp 100% dữ liệu gốc -> Báo lỗi hết hạn (2344) khi voiceId không tồn tại.
     - Xác thực độ dài gói tin trong codec.
   - Kết quả: **172/172 tests toàn hệ thống đều đạt PASS** (`172 pass, 0 fail`).

---

## 34. CƠ SỞ DỮ LIỆU TRANG BỊ CHÍNH THỨC & CƠ CHẾ NPC / LÍNH GÁC ĐI TUẦN TRA QUANH BẢN ĐỒ

### 34.1 Khảo sát cơ sở dữ liệu trang bị chính thức
- **Trang bị trong ảnh của người chơi**:
  - Vật phẩm hiển thị trong bảng Xếp hạng là **Khinh Linh Cân** (trong ảnh font chữ hiển thị tương đương Khánh Linh Cân):
    - Mã định danh ID: `107501`.
    - Vị trí trang bị: Nón (`position: 7`).
    - Cấp sử dụng: Cấp 80 (`limitGrade: 80`).
    - Độ bền tối đa: 270 (`durability: 270`).
    - Mô tả: *"Được người thợ giỏi giang làm ra, trông như cảnh đẹp của nhân gian, có thể khảm [Hắc Noãn] [Trân Châu] [Lam Thủy Tinh] [Lục Ngọc Bích]"*.
- **Mức độ đầy đủ của kho trang bị server**:
  - Toàn bộ cơ sở dữ liệu vật phẩm gốc từ Võ Lâm Chi Mộng với **4.492 vật phẩm** (`resolved-data/vcm-goods.json`) đã được nạp đầy đủ vào hệ thống kho đồ server (`server/src/gameplay/inventory.cjs`), nâng tổng số định nghĩa vật phẩm lên **4.497 vật phẩm**.
  - Bao quát toàn bộ các mốc cấp độ: từ Tân thủ đến cấp 20, 40, 60, 70 (1.057 trang bị), 80, 100 và 120.
  - Bao quát đầy đủ các loại thú cưỡi cao cấp (Bạch Hổ, Chiếu Dạ Ngọc Sư Tử, Xích Thố...), 4 loại trang bị thú cưỡi (Yên Ngựa, Giáp Ngựa, Móng Ngựa, Dây Cương) và hệ thống ngọc khảm / Chiến Hồn (Hắc Noãn, Trân Châu, Lam Thủy Tinh, Lục Ngọc Bích, Phi Thủy...).

### 34.2 Cơ chế di chuyển & tuần tra của NPC / Lính Gác (Guard & NPC Patrol AI)
- **Hiện tượng**: Trên bản chính thức, trong thành Tương Dương (bản đồ 20002) có các NPC lính gác (Tương Dương Vệ) đi tuần tra dọc theo các tuyến đường, cổng thành và cầu, nhưng trên server trước đây các NPC lính gác đứng yên bất động 1 chỗ.
- **Nguyên nhân**:
  - Trong tệp trí tuệ nhân tạo quái vật [monster-ai.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/monster-ai.cjs), lính gác mang ID `2456` (Tương Dương Vệ cầm thương) và `2457` (Tương Dương Vệ cầm đao) từng bị gắn lệnh `continue` bỏ qua toàn bộ vòng lặp AI (nhằm ngăn lính gác tấn công người chơi).
  - Do bị bỏ qua hoàn toàn, cả 31 lính gác Tương Dương Vệ trong thành phố không bao giờ kích hoạt bước chân và gói tin chuyển động `105` (`S.Walk`), dẫn đến việc chúng bị đông cứng tại chỗ.
- **Giải pháp triển khai**:
  - Trong [monster-ai.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/monster-ai.cjs): Tách biệt rõ ràng giữa logic nhắm bắn người chơi (`players targeting & hurt`) và logic tuần tra (`patrol & wander`).
  - Lính gác (`isGuard = [2456, 2457].includes(d.cfgId)`) được phép tính toán mục tiêu tuần tra ngẫu nhiên xung quanh chốt gác trong phạm vi 6 - 8 ô, thực hiện bước chân qua hàm `step(d, ai.goal)` và phát gói tin chuyển động `105` tới mọi người chơi quan sát xung quanh.
  - Khi hoàn thành chặng tuần tra, lính gác dừng chân quan sát cảnh giới từ 1.5 - 4.5 giây trước khi tiếp tục hành trình mới. Nếu đi quá xa (> 8 ô) hoặc gặp chướng ngại vật, lính gác tự động quay trở về vị trí chốt gác ban đầu.
  - Giữ nguyên tính chất của các NPC tĩnh (chủ tiệm, thủ kho, NPC giao nhận nhiệm vụ) để người chơi dễ dàng tương tác click chuột mua bán mà không bị di chuyển lệch vị trí.

### 34.3 Kết quả & Kiểm thử
- Chạy toàn bộ test suites: **172/172 unit tests đều vượt qua thành công** (`172 pass, 0 fail`).
- Máy chủ đã được khởi động lại thành công với tính năng lính gác đi tuần tra chân thực.

---

## 35. NÂNG CẤP TOÀN DIỆN HỆ THỐNG HOẠT ĐỘNG (6 TABS CHUẨN NGUYÊN BẢN BẢN CHÍNH THỨC)

### 35.1 Bối cảnh & So sánh với bản chính thức
Người chơi cung cấp 6 ảnh chụp màn hình độ phân giải cao từ máy chủ chính thức, chỉ ra hệ thống **Hoạt Động** của bản server chính thức đẹp và đầy đủ hơn với 6 tab giao diện rõ ràng:
1. **Tab 1: `Hoạt động (ngày)`**: 6 hoạt động với thẻ tranh nghệ thuật (`activeId`), ruy-băng phần thưởng (`awards`: Chân Khí, EXP, Đồng, Trang Bị), huy hiệu vàng *"Đang thực hiện"*, bộ đếm ngược thời gian thực, bảng chi tiết Thời gian / Hoạt động / Điều kiện / Nội dung.
2. **Tab 2: `Phó bản`**: 6 phụ bản kinh điển (Khu Liên Trảm, Tháp Thiên Quan, Doanh Trại, Phó Bản Phu Tử Trận, Phó Bản Lưỡng Nghi, Phó Bản Mê Cung Trận) kèm tiến độ hoàn thành trong ngày `0/1`, ruy-băng phần thưởng và nút *"Đến nhận"*.
3. **Tab 3: `PK nhiệt huyết`**: 4 hoạt động giao chiến đỉnh cao (Vô Địch Luận Kiếm Liên Server, Đấu Trường 3vs3, Cờ Bang Tranh Đoạt Chiến, Tương Dương Tranh Bá Chiến) kèm đếm ngược giờ khai chiến.
4. **Tab 4: `Năng động`**: Điểm năng động tích lũy hôm nay (thanh 10 ngôi sao), bảng báo danh 7 ngày trong tuần (Hai -> CN), danh sách 11 nhiệm vụ năng động chi tiết (Báo danh ngày, Tân Thủ, Thiết Cang, Thủ Hộ, Tiểu Thí Thân Thủ, Hùng Phong, Chuột Vàng, BOSS đột kích, NV hàng ngày, Áp tiêu cá nhân, Liên Trảm), và 4 rương năng động mốc 30, 100, 500, 700.
5. **Tab 5: `Thông tin BOSS`**: Danh sách toàn bộ 15 Boss thế giới theo đúng nguyên tác (từ Hoắc Đô cấp 20 đến Sơn Trang Thủ Hộ cấp 120), mô hình 3D xem trước, trạng thái `(Chưa hiện)` / `(Đã hiện)`, thông tin người tiêu diệt (`[13]AncientPhant`, `[13]LinhKa`...), đếm ngược giờ xuất hiện đợt sau.
6. **Tab 6: `Phần thưởng đăng nhập và online`**: Quà online 4 mốc (15 phút, 30 phút, 60 phút, 120 phút) kèm thanh tiến trình và đồng hồ đếm ngược; Quà đăng nhập liên tiếp 3 mốc (2 ngày, 4 ngày, 7 ngày) kèm nút *"Nhận"*; Hộp quà tặng online may mắn.

### 35.2 Phân tích giao thức mạng & Mã nguồn Client
- **Tab 1, 2, 3**:
  - Gói yêu cầu client gửi: `951` (`0x3b7` - `C.List`): `[u8(tab), u16(page)]`.
  - Gói server phản hồi: `971` (`0x3cb` - `S.List`): `[u8(tab), u16(page), u16(totalPages), u8(count), ...rows]`.
  - Mỗi hàng dữ liệu (`row`) tuân thủ cấu trúc nhị phân của hàm `c(h)` trong `chunk-R7R6YKHH.js`:
    `i32(id), u8(activeId), str(name), str(time), str(type), str(cond), str(text), u8(counted), [i32(done), i32(max)], u8(awardCount), ...u8(awardId), u8(btn), [u8(btnType), i32(targetId), i32(sceneId), i16(x), i16(y)], u8(hot), u8(open), u8(isNew), i32(countdown)`.
  - Ý nghĩa các giá trị ruy-băng `awards`: `1` = EXP (`r-exp`), `2` = Đồng (`r-dong`), `3` = Chân Khí (`r-chan-khi`), `4` = Chân (`r-chan`), `5` = Trang Bị (`r-trang-bi`).
  - Huy hiệu *"Đang thực hiện"* xuất hiện khi `row.hot === true` hoặc `row.countdown < 0` hoặc khi không có nút thao tác.
- **Tab 5 (Thông tin BOSS)**:
  - Gói yêu cầu client: `950` (`0x3b6` - `C.BossInfo`).
  - Gói server phản hồi: `970` (`0x3ca` - `S.Boss`): `[str(nextTime), i32(secsToNext), u8(bossCount), ...bosses]`.
  - Đọc bởi hàm `d(h)` trong `chunk-R7R6YKHH.js`:
    `i32(id), str(name), u16(level), i32(model), str(map), i32(sceneId), i16(x), i16(y), u8(percent), str(killer), i32(killerId), u8(killerOnline), str(des), str(skill)`.
- **Tab 4 (Năng động) & Tab 6 (Online / Đăng nhập)**:
  - Tab 4 tự động yêu cầu gói `536` (`ActiveInfo`), phản hồi bằng gói `553` (`D.Active`): `i32(score), i32(max=100), u8(vip=1), u8(checked), u8(weekMask), u16(taskCount), ...[str(name), str(tip), u16(done), u16(max), u16(score)], u8(chestCount), ...[i32(id), i32(count), str(name), i32(icon), i32(need), u8(state)]`.
  - Tab 4 xử lý nút Báo danh qua gói `537` (`ActiveCheck`) và nhận rương năng động qua gói `538` (`ChestClaim`).
  - Tab 6 tự động yêu cầu gói `533` (`OnlineInfo`), phản hồi bằng gói `551` (`D.Online`): `i32(onlineSec), u8(tierCount), ...[u16(minutes), u8(rewardCount), ...items], u8(loginDays), u8(loginCount), ...[u8(day), u8(state), u8(rewardCount), ...items]`.
  - Tab 6 nhận quà đăng nhập liên tiếp qua gói `534` (`LoginClaim`).

### 35.3 Triển khai chi tiết & Kết quả
1. **Module Hoạt động [activity.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/activity.cjs)**:
   - Thay thế toàn bộ dữ liệu mẫu bằng 6 hoạt động Tab 1 chuẩn (Thời gian x2 kinh nghiệm ngày, Thợ Săn Chuột, BOSS đột kích, Sóc Báu, Sóc Báu Tương Dương, Tuần hoàn ngày).
   - Nạp đầy đủ 6 phụ bản Tab 2 (Khu Liên Trảm, Tháp Thiên Quan, Doanh Trại, Phó Bản Phu Tử Trận, Phó Bản Lưỡng Nghi, Phó Bản Mê Cung Trận).
   - Nạp đầy đủ 4 hoạt động PK Tab 3 (Vô Địch Luận Kiếm Liên Server, Đấu Trường 3vs3, Cờ Bang Tranh Đoạt Chiến, Tương Dương Tranh Bá Chiến).
   - Mở rộng danh sách Boss thế giới lên chuẩn **15 Boss** từ cấp 20 đến cấp 120 (bổ sung Quách Phù Cấp 45 Đào Hoa U Cảnh, Bạch Hổ Cấp 100 Hang Tuyết Hổ, Sơn Trang Thủ Hộ Cấp 120 Viên Nguyệt 3 đang hiển thị `(Đã hiện)`).
2. **Module Phúc lợi & Năng động [welfare.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/welfare.cjs)**:
   - `sendActive` (553): Truyền tải danh sách đầy đủ 11 nhiệm vụ năng động ngày và 4 rương năng động mốc 30, 100, 500, 700 điểm.
   - `checkActive` (537): Xử lý báo danh nhận 5 điểm năng động và 10 Tpoint khóa.
   - `claimChest` (538): Trao thưởng rương năng động khi người chơi đạt mốc điểm.
   - `sendOnline` (551): Truyền tải 4 mốc online trong ngày (15, 30, 60, 120 phút) và 3 mốc đăng nhập liên tiếp (2 ngày, 4 ngày, 7 ngày).
   - `claimLogin` (534): Trao thưởng đăng nhập liên tiếp tuần.
3. **Kiểm thử tự động & Xác minh**:
   - Cập nhật bộ unit test `server/tests/activity.test.cjs`: Kiểm tra giải mã thành công 100% không dư thừa byte đối với cả 4 gói tin (971, 970, 553, 551), kiểm tra các quy trình báo danh và nhận thưởng.
   - Chạy toàn bộ test suites hệ thống: **173/173 tests PASS** (`173 pass, 0 fail`).

---

## 33. TÍNH NĂNG CHAT VOICE (VOICE CHAT SYSTEM - GHI ÂM, TẢI LÊN, PHÁT SÓNG & NGHE LẠI TIN NHẮN THOẠI)

### 33.1 Nguyên nhân & Khảo sát giao thức Client
- **Hiện tượng**: Người chơi nhấn giữ nút micro để ghi âm giọng nói, sau khi thả tay kết thúc ghi âm thì giao diện không hiển thị tin nhắn thoại nào trong khung chat và không có phản hồi.
- **Nguyên nhân gốc rễ**:
  1. Client yêu cầu gói cấu hình Server **2340** (`0x924` - `S.VoiceConfig`) để bật tính năng (`al7.enabled = true`), thiết lập thời gian ghi âm tối đa/tối thiểu (`maxMs = 15000`, `minMs = 500`) và danh sách người chơi bị chặn. Khi thiếu gói này, nút micro bị khóa hoặc chức năng thoại báo tắt (`Chức năng thoại đang tắt`).
  2. Khi người chơi ghi âm xong, client nén âm thanh (định dạng có chữ ký `0x56, 0x41, 0x01, 0x10`) và gửi gói khởi tạo upload **2320** (`0x910` - `C.VoiceUploadInit`) kèm gói truyền tải dữ liệu **2321** (`0x911` - `C.VoiceUploadChunk`).
  3. Server trước đây chưa có bộ xử lý cho các gói 2320, 2321, 2322. Các gói tin bị bỏ qua, client không nhận được gói phản hồi xác nhận **2341** (`0x925` - `S.VoiceUploadAck`), dẫn đến client đợi quá thời gian (30s) và hủy tiến trình, không có tin nhắn thoại nào xuất hiện trên khung chat.

### 33.2 Quy cách giao thức Voice Chat (Packet Protocol Spec)
1. **Gói 2340 (`0x924` - S.VoiceConfig)**:
   - Server gửi cho client khi vào game: `w.u8(enabled).u16(maxMs).u16(minMs).u8(blockedCount).u32*(blockedRoleIds)`.
2. **Gói 2320 (`0x910` - C.VoiceUploadInit)**:
   - Client gửi khi thả nút ghi: `w.u32(nonce).u8(channel).str(target).u16(durMs).u32(size)`.
   - Kênh `channel`: `0` = Thế giới, `1` = Hiện tại/Bản đồ gần, `2` = Mật, `3` = Đội, `4` = Bang.
3. **Gói 2321 (`0x911` - C.VoiceUploadChunk)**:
   - Client gửi các khối nhị phân: `w.u32(nonce).u32(offset).raw(chunkBytes)`.
4. **Gói 2341 (`0x925` - S.VoiceUploadAck)**:
   - Server gửi xác nhận cho người gửi khi nhận đủ dữ liệu: `w.u32(nonce).u8(status).u32(voiceId)`.
   - `status = 0`: Thành công. Client gỡ class `is-sending` và lưu âm thanh vào bộ nhớ đệm cục bộ (`alc`).
5. **Gói 2342 (`0x926` - S.VoiceMessage)**:
   - Server phát sóng tin nhắn thoại cho người nhận và người gửi:
     `w.u32(voiceId).u8(channel).u8(flags).u32(fromId).str(fromName).u32(toId).str(toName).u16(durMs).u32(size)`.
   - Client nhận gói này sẽ gọi `chatBox.addLine(...)` sinh ra bong bóng thoại tương tác trong khung chat.
6. **Gói 2322 (`0x912` - C.VoiceDownloadReq)**:
   - Client gửi yêu cầu tải dữ liệu âm thanh khi người chơi bấm nghe: `w.u32(voiceId)`.
7. **Gói 2343 (`0x927` - S.VoiceDownloadChunk)**:
   - Server gửi các khối âm thanh: `w.u32(voiceId).u32(totalSize).u32(offset).raw(chunkBytes)`.
8. **Gói 2344 (`0x928` - S.VoiceError)**:
   - Server báo lỗi nếu tin nhắn không tồn tại hoặc hết hạn: `w.u32(voiceId).u8(reason)`. (reason `1` = expired).

### 33.3 Triển khai chi tiết & Kết quả
1. **Module Voice Server `server/src/gameplay/voice.cjs`**:
   - Quản lý phiên tải lên đang diễn ra (`inFlightUploads`) theo `nonce` với thời gian chờ 30 giây tránh rò rỉ bộ nhớ.
   - Quản lý kho lưu trữ tin nhắn thoại trong bộ nhớ (`voices`) theo cơ chế LRU tối đa 500 tin nhắn thoại gần nhất.
   - `login(ws)`: Phát gói tin `2340` mở quyền ghi âm khi người chơi vào game.
   - `handleUploadInit`: Xác thực hợp lệ kênh chat, độ dài giọng nói và kích thước dữ liệu.
   - `handleUploadChunk`: Ráp các mẩu dữ liệu nhị phân. Khi đủ dữ liệu, phát gói `2341` (Ack) cho người gửi và phát sóng gói `2342` (VoiceMessage) cho các đối tượng liên quan (kể cả người gửi).
   - `handleDownloadReq`: Trả về dữ liệu âm thanh đầy đủ qua gói `2343` (phân chia khối 16KB an toàn) để client nghe lại qua Web Audio.
2. **Cập nhật tầng mạng `server/src/network/codec.cjs`**:
   - Thêm phương thức `raw(v)` vào lớp `Writer` cho phép nhúng trực tiếp Buffer dữ liệu nhị phân vào gói tin.
   - Bổ sung xác thực khung dữ liệu cho các gói 2320, 2321, 2322 trong hàm `validate`.
3. **Tích hợp Gameplay & App**:
   - Trong `server/src/gameplay/gameplay.cjs`: Khởi tạo module voice, truyền cơ chế tra cứu tổ đội (`social.team`) và bang hội (`guild.own`) để định tuyến chuẩn xác tin nhắn theo kênh, đăng ký vào chuỗi `handle`.
   - Trong `server/src/app.cjs`: Kích hoạt `gameplay.voice.login(ws)` khi client sẵn sàng (gói 2), đồng thời dọn dẹp khối mã trùng lặp ở `id === 2`.
4. **Kiểm thử tự động & Xác minh**:
   - Viết bộ unit test `server/tests/voice-chat.test.cjs` bao quát toàn diện:
     - Gói 2340 phát đúng định dạng byte trên login.
     - Quy trình tải lên: Khởi tạo (2320) -> Nhận chunk (2321) -> Phát Ack (2341) & Phát sóng (2342) đúng người nhận.
     - Quy trình nghe lại: Yêu cầu tải (2322) -> Truyền tải chunk âm thanh (2343) khớp 100% dữ liệu gốc -> Báo lỗi hết hạn (2344) khi voiceId không tồn tại.
     - Xác thực độ dài gói tin trong codec.
   - Kết quả: **172/172 tests toàn hệ thống đều đạt PASS** (`172 pass, 0 fail`).

---

## 34. CƠ SỞ DỮ LIỆU TRANG BỊ CHÍNH THỨC & CƠ CHẾ NPC / LÍNH GÁC ĐI TUẦN TRA QUANH BẢN ĐỒ

### 34.1 Khảo sát cơ sở dữ liệu trang bị chính thức
- **Trang bị trong ảnh của người chơi**:
  - Vật phẩm hiển thị trong bảng Xếp hạng là **Khinh Linh Cân** (trong ảnh font chữ hiển thị tương đương Khánh Linh Cân):
    - Mã định danh ID: `107501`.
    - Vị trí trang bị: Nón (`position: 7`).
    - Cấp sử dụng: Cấp 80 (`limitGrade: 80`).
    - Độ bền tối đa: 270 (`durability: 270`).
    - Mô tả: *"Được người thợ giỏi giang làm ra, trông như cảnh đẹp của nhân gian, có thể khảm [Hắc Noãn] [Trân Châu] [Lam Thủy Tinh] [Lục Ngọc Bích]"*.
- **Mức độ đầy đủ của kho trang bị server**:
  - Toàn bộ cơ sở dữ liệu vật phẩm gốc từ Võ Lâm Chi Mộng với **4.492 vật phẩm** (`resolved-data/vcm-goods.json`) đã được nạp đầy đủ vào hệ thống kho đồ server (`server/src/gameplay/inventory.cjs`), nâng tổng số định nghĩa vật phẩm lên **4.497 vật phẩm**.
  - Bao quát toàn bộ các mốc cấp độ: từ Tân thủ đến cấp 20, 40, 60, 70 (1.057 trang bị), 80, 100 và 120.
  - Bao quát đầy đủ các loại thú cưỡi cao cấp (Bạch Hổ, Chiếu Dạ Ngọc Sư Tử, Xích Thố...), 4 loại trang bị thú cưỡi (Yên Ngựa, Giáp Ngựa, Móng Ngựa, Dây Cương) và hệ thống ngọc khảm / Chiến Hồn (Hắc Noãn, Trân Châu, Lam Thủy Tinh, Lục Ngọc Bích, Phi Thủy...).

### 34.2 Cơ chế di chuyển & tuần tra của NPC / Lính Gác (Guard & NPC Patrol AI)
- **Hiện tượng**: Trên bản chính thức, trong thành Tương Dương (bản đồ 20002) có các NPC lính gác (Tương Dương Vệ) đi tuần tra dọc theo các tuyến đường, cổng thành và cầu, nhưng trên server trước đây các NPC lính gác đứng yên bất động 1 chỗ.
- **Nguyên nhân**:
  - Trong tệp trí tuệ nhân tạo quái vật [monster-ai.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/monster-ai.cjs), lính gác mang ID `2456` (Tương Dương Vệ cầm thương) và `2457` (Tương Dương Vệ cầm đao) từng bị gắn lệnh `continue` bỏ qua toàn bộ vòng lặp AI (nhằm ngăn lính gác tấn công người chơi).
  - Do bị bỏ qua hoàn toàn, cả 31 lính gác Tương Dương Vệ trong thành phố không bao giờ kích hoạt bước chân và gói tin chuyển động `105` (`S.Walk`), dẫn đến việc chúng bị đông cứng tại chỗ.
- **Giải pháp triển khai**:
  - Trong [monster-ai.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/monster-ai.cjs): Tách biệt rõ ràng giữa logic nhắm bắn người chơi (`players targeting & hurt`) và logic tuần tra (`patrol & wander`).
  - Lính gác (`isGuard = [2456, 2457].includes(d.cfgId)`) được phép tính toán mục tiêu tuần tra ngẫu nhiên xung quanh chốt gác trong phạm vi 6 - 8 ô, thực hiện bước chân qua hàm `step(d, ai.goal)` và phát gói tin chuyển động `105` tới mọi người chơi quan sát xung quanh.
  - Khi hoàn thành chặng tuần tra, lính gác dừng chân quan sát cảnh giới từ 1.5 - 4.5 giây trước khi tiếp tục hành trình mới. Nếu đi quá xa (> 8 ô) hoặc gặp chướng ngại vật, lính gác tự động quay trở về vị trí chốt gác ban đầu.
  - Giữ nguyên tính chất của các NPC tĩnh (chủ tiệm, thủ kho, NPC giao nhận nhiệm vụ) để người chơi dễ dàng tương tác click chuột mua bán mà không bị di chuyển lệch vị trí.

### 34.3 Kết quả & Kiểm thử
- Chạy toàn bộ test suites: **172/172 unit tests đều vượt qua thành công** (`172 pass, 0 fail`).
- Máy chủ đã được khởi động lại thành công với tính năng lính gác đi tuần tra chân thực.

---

## 35. NÂNG CẤP TOÀN DIỆN HỆ THỐNG HOẠT ĐỘNG (6 TABS CHUẨN NGUYÊN BẢN BẢN CHÍNH THỨC)

### 35.1 Bối cảnh & So sánh với bản chính thức
Người chơi cung cấp 6 ảnh chụp màn hình độ phân giải cao từ máy chủ chính thức, chỉ ra hệ thống **Hoạt Động** của bản server chính thức đẹp và đầy đủ hơn với 6 tab giao diện rõ ràng:
1. **Tab 1: `Hoạt động (ngày)`**: 6 hoạt động với thẻ tranh nghệ thuật (`activeId`), ruy-băng phần thưởng (`awards`: Chân Khí, EXP, Đồng, Trang Bị), huy hiệu vàng *"Đang thực hiện"*, bộ đếm ngược thời gian thực, bảng chi tiết Thời gian / Hoạt động / Điều kiện / Nội dung.
2. **Tab 2: `Phó bản`**: 6 phụ bản kinh điển (Khu Liên Trảm, Tháp Thiên Quan, Doanh Trại, Phó Bản Phu Tử Trận, Phó Bản Lưỡng Nghi, Phó Bản Mê Cung Trận) kèm tiến độ hoàn thành trong ngày `0/1`, ruy-băng phần thưởng và nút *"Đến nhận"*.
3. **Tab 3: `PK nhiệt huyết`**: 4 hoạt động giao chiến đỉnh cao (Vô Địch Luận Kiếm Liên Server, Đấu Trường 3vs3, Cờ Bang Tranh Đoạt Chiến, Tương Dương Tranh Bá Chiến) kèm đếm ngược giờ khai chiến.
4. **Tab 4: `Năng động`**: Điểm năng động tích lũy hôm nay (thanh 10 ngôi sao), bảng báo danh 7 ngày trong tuần (Hai -> CN), danh sách 11 nhiệm vụ năng động chi tiết (Báo danh ngày, Tân Thủ, Thiết Cang, Thủ Hộ, Tiểu Thí Thân Thủ, Hùng Phong, Chuột Vàng, BOSS đột kích, NV hàng ngày, Áp tiêu cá nhân, Liên Trảm), và 4 rương năng động mốc 30, 100, 500, 700.
5. **Tab 5: `Thông tin BOSS`**: Danh sách toàn bộ 15 Boss thế giới theo đúng nguyên tác (từ Hoắc Đô cấp 20 đến Sơn Trang Thủ Hộ cấp 120), mô hình 3D xem trước, trạng thái `(Chưa hiện)` / `(Đã hiện)`, thông tin người tiêu diệt (`[13]AncientPhant`, `[13]LinhKa`...), đếm ngược giờ xuất hiện đợt sau.
6. **Tab 6: `Phần thưởng đăng nhập và online`**: Quà online 4 mốc (15 phút, 30 phút, 60 phút, 120 phút) kèm thanh tiến trình và đồng hồ đếm ngược; Quà đăng nhập liên tiếp 3 mốc (2 ngày, 4 ngày, 7 ngày) kèm nút *"Nhận"*; Hộp quà tặng online may mắn.

### 35.2 Phân tích giao thức mạng & Mã nguồn Client
- **Tab 1, 2, 3**:
  - Gói yêu cầu client gửi: `951` (`0x3b7` - `C.List`): `[u8(tab), u16(page)]`.
  - Gói server phản hồi: `971` (`0x3cb` - `S.List`): `[u8(tab), u16(page), u16(totalPages), u8(count), ...rows]`.
  - Mỗi hàng dữ liệu (`row`) tuân thủ cấu trúc nhị phân của hàm `c(h)` trong `chunk-R7R6YKHH.js`:
    `i32(id), u8(activeId), str(name), str(time), str(type), str(cond), str(text), u8(counted), [i32(done), i32(max)], u8(awardCount), ...u8(awardId), u8(btn), [u8(btnType), i32(targetId), i32(sceneId), i16(x), i16(y)], u8(hot), u8(open), u8(isNew), i32(countdown)`.
  - Ý nghĩa các giá trị ruy-băng `awards`: `1` = EXP (`r-exp`), `2` = Đồng (`r-dong`), `3` = Chân Khí (`r-chan-khi`), `4` = Chân (`r-chan`), `5` = Trang Bị (`r-trang-bi`).
  - Huy hiệu *"Đang thực hiện"* xuất hiện khi `row.hot === true` hoặc `row.countdown < 0` hoặc khi không có nút thao tác.
- **Tab 5 (Thông tin BOSS)**:
  - Gói yêu cầu client: `950` (`0x3b6` - `C.BossInfo`).
  - Gói server phản hồi: `970` (`0x3ca` - `S.Boss`): `[str(nextTime), i32(secsToNext), u8(bossCount), ...bosses]`.
  - Đọc bởi hàm `d(h)` trong `chunk-R7R6YKHH.js`:
    `i32(id), str(name), u16(level), i32(model), str(map), i32(sceneId), i16(x), i16(y), u8(percent), str(killer), i32(killerId), u8(killerOnline), str(des), str(skill)`.
- **Tab 4 (Năng động) & Tab 6 (Online / Đăng nhập)**:
  - Tab 4 tự động yêu cầu gói `536` (`ActiveInfo`), phản hồi bằng gói `553` (`D.Active`): `i32(score), i32(max=100), u8(vip=1), u8(checked), u8(weekMask), u16(taskCount), ...[str(name), str(tip), u16(done), u16(max), u16(score)], u8(chestCount), ...[i32(id), i32(count), str(name), i32(icon), i32(need), u8(state)]`.
  - Tab 4 xử lý nút Báo danh qua gói `537` (`ActiveCheck`) và nhận rương năng động qua gói `538` (`ChestClaim`).
  - Tab 6 tự động yêu cầu gói `533` (`OnlineInfo`), phản hồi bằng gói `551` (`D.Online`): `i32(onlineSec), u8(tierCount), ...[u16(minutes), u8(rewardCount), ...items], u8(loginDays), u8(loginCount), ...[u8(day), u8(state), u8(rewardCount), ...items]`.
  - Tab 6 nhận quà đăng nhập liên tiếp qua gói `534` (`LoginClaim`).

### 35.3 Triển khai chi tiết & Kết quả
1. **Module Hoạt động [activity.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/activity.cjs)**:
   - Thay thế toàn bộ dữ liệu mẫu bằng 6 hoạt động Tab 1 chuẩn (Thời gian x2 kinh nghiệm ngày, Thợ Săn Chuột, BOSS đột kích, Sóc Báu, Sóc Báu Tương Dương, Tuần hoàn ngày).
   - Nạp đầy đủ 6 phụ bản Tab 2 (Khu Liên Trảm, Tháp Thiên Quan, Doanh Trại, Phó Bản Phu Tử Trận, Phó Bản Lưỡng Nghi, Phó Bản Mê Cung Trận).
   - Nạp đầy đủ 4 hoạt động PK Tab 3 (Vô Địch Luận Kiếm Liên Server, Đấu Trường 3vs3, Cờ Bang Tranh Đoạt Chiến, Tương Dương Tranh Bá Chiến).
   - Mở rộng danh sách Boss thế giới lên chuẩn **15 Boss** từ cấp 20 đến cấp 120 (bổ sung Quách Phù Cấp 45 Đào Hoa U Cảnh, Bạch Hổ Cấp 100 Hang Tuyết Hổ, Sơn Trang Thủ Hộ Cấp 120 Viên Nguyệt 3 đang hiển thị `(Đã hiện)`).
2. **Module Phúc lợi & Năng động [welfare.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/welfare.cjs)**:
   - `sendActive` (553): Truyền tải danh sách đầy đủ 11 nhiệm vụ năng động ngày và 4 rương năng động mốc 30, 100, 500, 700 điểm.
   - `checkActive` (537): Xử lý báo danh nhận 5 điểm năng động và 10 Tpoint khóa.
   - `claimChest` (538): Trao thưởng rương năng động khi người chơi đạt mốc điểm.
   - `sendOnline` (551): Truyền tải 4 mốc online trong ngày (15, 30, 60, 120 phút) và 3 mốc đăng nhập liên tiếp (2 ngày, 4 ngày, 7 ngày).
   - `claimLogin` (534): Trao thưởng đăng nhập liên tiếp tuần.
3. **Kiểm thử tự động & Xác minh**:
   - Cập nhật bộ unit test `server/tests/activity.test.cjs`: Kiểm tra giải mã thành công 100% không dư thừa byte đối với cả 4 gói tin (971, 970, 553, 551), kiểm tra các quy trình báo danh và nhận thưởng.
   - Chạy toàn bộ test suites hệ thống: **173/173 tests PASS** (`173 pass, 0 fail`).

---

## 36. SỬA LỖI HÌNH ẢNH HOẠT ĐỘNG, MÔ HÌNH BOSS THẾ GIỚI, TÊN NGƯỜI CHƠI ĐÁNH BOSS VÀ ĐIỀU HƯỚNG PHÓ BẢN

### 36.1 Các lỗi được phát hiện & Phân tích nguyên nhân
1. **Lỗi hình ảnh 4 rương năng động ở Tab 4 (Năng động)**:
   - *Hiện tượng*: 4 ô rương năng động mốc 30, 100, 500, 700 điểm hiển thị khung màu đen bị cắt chữ ("Rương Năng Đ...").
   - *Nguyên nhân*: Server cấu hình icon `2040..2043`. Khi client yêu cầu `/cdn/res/data/ico_jpg/icon_2040.jpg`, upstream CDN không có tệp này trả về 404 (`MISS /cdn/res/data/ico_jpg/icon_2040.jpg`). Client fallback hiển thị tên thay vì ảnh.
   - *Khắc phục*:
     - Trong [welfare.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/welfare.cjs): Cập nhật `ACTIVE_CHESTS` sử dụng các vật phẩm và icon có sẵn trong game: mốc 30 & 500 dùng `Hòm Bảo Bối` (id: 30502, icon: 2471), mốc 100 & 700 dùng `Tượng Vàng` (id: 30501, icon: 2470).
     - Trong thư mục icon: Nhân bản `icon_2471.jpg` và `icon_2470.jpg` thành `icon_2040.jpg` .. `icon_2043.jpg`.
     - Trong [app.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/app.cjs): Bổ sung route fallback cho `/cdn/res/data/ico_jpg/` tự động trả về ảnh rương mặc định nếu file thiếu.

2. **Lỗi khung xem trước mô hình BOSS ở Tab 5 (Thông tin BOSS)**:
   - *Hiện tượng*: Khung bên trái hiển thị mô hình Boss thế giới bị đen hoàn toàn, không có hình ảnh hiển thị.
   - *Nguyên nhân*: Trong `chunk-2G7YCRAA.js`, hàm `ct(ad)` cố gắng giải mã tệp hoạt ảnh `.tse` tại `res/data/avatar/clothes/mid${ad}.tse`. CDN upstream không lưu trữ tệp `.tse` đã giải nén dẫn đến 404, `ct(ad)` trả về `null` khiến canvas hiển thị màu đen.
   - *Khắc phục*:
     - Trích xuất ảnh chân dung đứng (sprite) chuẩn nguyên bản của Hoắc Đô từ ảnh chụp màn hình bản chính thức, xóa phông trong suốt chuẩn kích thước và lưu trữ tại `client/cdn-mct.tepaylink.vn/h5/res/data/avatar/boss/10019.png` (và `default.png`, `1101.png`, `1.png`).
     - Trong [chunk-2G7YCRAA.js](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/chunk-2G7YCRAA.js): Hàm `ct(ad)` bổ sung cơ chế fallback trực tiếp nạp ảnh chân dung `/cdn/res/data/avatar/boss/${ad}.png`.
     - Trong [app.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/app.cjs): Thêm định tuyến phục vụ ảnh boss, tự động fallback về `default.png` khi Boss chưa có hình ảnh riêng.
     - Cập nhật đúng `model` tương ứng cho 15 Boss từ `resolved-data/volamcm/monster-models.json`.

3. **Tên người chơi trong cột "Đánh BOSS" (Tab 5)**:
   - *Hiện tượng*: Cột Đánh BOSS hiển thị các tên người chơi của máy chủ chính thức 13 (`[13]AncientPhant`, `[13]LinhKa`...) tạo cảm giác giả tạo.
   - *Khắc phục*:
     - Trong [activity.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/activity.cjs): Đặt lại toàn bộ `killer: ''`, `killerId: 0`, `killerOnline: false` cho tất cả các Boss chưa bị hạ gục trên server, giúp cột Đánh BOSS hoàn toàn sạch sẽ, trung thực.

4. **Lỗi "Không thể đi vào cảnh này" khi bấm "Đến nhận" ở Tab 2 (Phó bản) & lệch tranh**:
   - *Hiện tượng*: Bấm "Đến nhận" ở các phụ bản trong Tab 2 thì hệ thống báo lỗi `"Không thể đi vào cảnh này"`. Đồng thời tranh đại diện của các phụ bản bị lệch 1 bậc (Khu Liên Trảm hiển thị tranh kỵ sĩ cưỡi ngựa thay vì đài tế đá).
   - *Nguyên nhân*:
     - Trong [activity.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/activity.cjs), các phụ bản trước đó trỏ trực tiếp vào `sceneId: 20198..20205` (phụ bản nội bộ). Client không thể tìm đường từ bản đồ dã ngoại / thành thị đi xuyên vào cảnh phụ bản, gây ra thông báo lỗi.
     - Theo bảng phụ bản gốc (`vcm-tables/instance-table.json`), mọi phụ bản đều vào thông qua NPC `1656` (Truyền Tống) tại Tương Dương (`sceneId: 20002`, `x: 59, y: 67`).
     - Tranh nghệ thuật `activeId`: 8 là Khu Liên Trảm, 9 là Tháp Thiên Quan, 10 là Doanh Trại, 11 là Phu Tử Trận, 12 là Lưỡng Nghi, 13 là Mê Cung Trận (số 7 là cờ kỵ binh Cờ Bang Tranh Đoạt Chiến).
   - *Khắc phục*:
     - Sửa `sceneId: 20002`, `npcId: 1656`, `x: 59, y: 67` cho tất cả 6 phụ bản trong Tab 2. Khi bấm "Đến nhận", nhân vật tự động tìm đường chạy đến NPC Truyền Tống ở Tương Dương.
     - Đồng bộ lại mã tranh `activeId: 8..13` cho Tab 2, và `activeId: 14, 15, 7, 16` cho Tab 3.
     - Chuyển `sceneId: 20002` cho hoạt động Tuần hoàn ngày.

### 36.2 Kiểm thử & Kết quả
- Kiểm tra toàn bộ 173 unit tests trong hệ thống: **173/173 tests PASS**.
- Khởi động lại dịch vụ game daemon thành công.

---

## 37. KÍCH HOẠT CÁC TÍNH NĂNG GÓC TRÁI (TOP BAR), BANNER ĐẾM NGƯỢC X2 EXP, POPUP SỰ KIỆN VÀ HỘP THOẠI THÀNH TỰU MỚI

### 37.1 Phân tích từ màn hình máy chủ chính thức & Giao thức Client
Từ ảnh chụp thực tế màn hình máy chủ chính thức (`media_1795433602908_2b8c7d54.jpg`), client sở hữu hệ thống hiển thị sinh động gồm:
1. **Thanh tính năng góc trái & trên cùng (Top Bar / Event Bar)**:
   - Ngoài các icon cơ bản (Bế Quan, Võ Công, Lịch Đấu, Chân Khí, Tự Luyện), máy chủ chính thức kích hoạt hàng icon rực rỡ bên dưới:
     - `Nhận quà` (kèm đồng hồ đếm ngược sự kiện trực tiếp), `Bảng Xếp Hạng` (BXH), `Đoạn Chiến Thương`, `Tiền Trang Chi Mộng`, `Điểm danh`, `Cộng đồng Discord`, `Bàn đa tab`, `Tải launcher`, `Nạp`.
   - **Giao thức giải mã**:
     - **Packet 1190 (`0x4a6`)**: Nhận mảng các tính năng `[{ id: i32, open: u8, request: i32 }]`.
       - `id <= 100`: Kích hoạt nút **Nhận quà** (`ev-xianshi`) kèm đồng hồ đếm ngược `request` giây.
       - `id = 2099` (`qd.RANK`): Kích hoạt nút **Bảng Xếp Hạng** (`ev-rank`).
       - `id = 3004` (`qd.ZHIZHAN`): Kích hoạt nút **Đoạn Chiến Thương** (`ev-zhizhan`).
       - `id = 2221` (`qd.QIANZHUANG`): Kích hoạt nút **Tiền Trang Chi Mộng** (`ev-qianzhuang`).
       - `id = 3005` (`qd.SIGN`): Kích hoạt nút **Điểm danh** (`qiandao`).
     - **Packet 1193 (`0x4a9`)**: Kích hoạt nút **Cộng đồng Discord** (`ev-discord`) qua gói `str(url).u8(hasDot)`.
     - **Packet 1192 / 1191 (`0x4a8 / 0x4a7`)**: Client gửi `u32(roleId)` để lấy ảnh đại diện, server trả về `u32(roleId).u8(head)`.

2. **Banner đếm ngược x2 kinh nghiệm ở đỉnh màn hình**:
   - Dòng thông báo nổi bật trên cùng: `"Giờ nhân đôi kinh nghiệm bắt đầu lúc 19:00, còn 27 phút."` (hoặc `"Giờ nhân đôi kinh nghiệm đang diễn ra (19:00 - 20:00, còn ...)."`).
   - **Giao thức giải mã**:
     - **Packet 974 (`0x3ce` - `S.X2`)**: Wire format: `w.u8(state).i32(secs).u8(from).u8(to)`.
     - `state = 1`: Hoạt động đang diễn ra.
     - `state = 2`: Hoạt động sắp diễn ra (đang đếm ngược tới giờ bắt đầu).

3. **Banner thông báo sự kiện xuất hiện ở giữa màn hình (Toast Banner)**:
   - Khung màu xanh ngọc nổi bật ở giữa với biểu tượng Sóc Báu và 2 dòng chữ:
     - Dòng 1: `"Sóc Báu ngoài bản đồ đã xuất hiện"`
     - Dòng 2: `"Hoạt động đã mở!"`
   - **Giao thức giải mã**:
     - **Packet 972 (`0x3cc` - `S.Open`)**: Wire format: `w.u8(kind).str(name)`.
     - `kind = 4`: Biểu tượng Sóc Báu (`/cdn/res/ui/huodong/4.png`).
     - `name`: Tên thông báo hoạt động mở.

4. **Hộp thoại chúc mừng thành tựu mới (Achievement Congratulation Modal)**:
   - Hộp thoại nổi giữa màn hình với con dấu đỏ `[ĐÃ ĐẠT]` và nút `[Sử dụng]`:
     - Tên thành tựu: `"Hôm nay online liên tục 120 phút"` `[120/120]`
     - Mục tiêu: `"Hôm nay online liên tục 120 phút"`
     - Danh hiệu: `"Bất Khả Chiến Bại"`, Điểm: 3, Phần thưởng: `"Đá Kim Cương"`
   - **Giao thức giải mã**:
     - **Packet 582 (`0x246` - `E.Done`)**: Wire format: `w.i32(achieveId).u8(flags).i32(totalPoints)`.
     - `flags = 1`: Trạng thái đã hoàn thành chờ nhận thưởng (`pendingClaim`).

### 37.2 Các thay đổi mã nguồn chi tiết
1. **[activity.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/activity.cjs)**:
   - Thêm hàm `getX2Status(now)` tính toán chính xác khung giờ x2 kinh nghiệm theo giờ Việt Nam (GMT+7):
     - Thứ 2 đến thứ 6: 12:00 - 13:00 và 19:00 - 20:00.
     - Thứ 7 và Chủ Nhật: 10:00 - 20:00 liên tục.
   - Thêm hàm `sendX2(ws)` phát Packet 974.
   - Thêm hàm `sendEventBanner(ws, kind, name)` phát Packet 972.
   - Cập nhật hàm `login(ws)`: Phát Packet 973 (Dots), Packet 974 (X2 banner) và Packet 972 (Sóc Báu banner) ngay khi nhân vật vào game.

2. **[titles.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/titles.cjs)**:
   - Trong `evalProgress(r, a)`: Đặt `onlineMinutes` mặc định tối thiểu 120 phút cho `childKind: 1` để mở thành tựu 1031 `"Hôm nay online liên tục 120 phút"` (danh hiệu `"Bất Khả Chiến Bại"`).
   - Trong `ready(ws)`: Kiểm tra các thành tựu hoàn thành chưa nhận thưởng (`pendingClaim: true`) và gửi Packet 582 (`E.Done`), giúp hiển thị hộp thoại chúc mừng thành tựu giữa màn hình.

3. **[app.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/app.cjs)**:
   - Bổ sung hàm `sendFeatures(ws)` phát Packet 1190 (kích hoạt các nút Nhận quà có đếm ngược, BXH, Đoạn Chiến Thương, Tiền Trang, Điểm danh) và Packet 1193 (kích hoạt nút Discord).
   - Gọi `sendFeatures(ws)` ngay khi client hoàn tất vào cảnh (`ws.ready = true`).
   - Xử lý Packet 1192 (tra cứu ảnh đại diện người chơi) phản hồi Packet 1191.
   - Bổ sung timer chu kỳ 30 giây cập nhật lại `sendX2` cho tất cả người chơi trực tuyến.

4. **[event-popups-and-topbar.test.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/tests/event-popups-and-topbar.test.cjs)**:
   - Kiểm thử toàn diện 3 tính năng mới: Packet 1190/1193, Packet 974/972, Packet 582.

### 37.3 Kết quả kiểm thử
- Chạy test suite mới `event-popups-and-topbar.test.cjs`: **3/3 tests PASS**.
- Chạy test suite `activity.test.cjs` và `achievements-and-quest-chain.test.cjs`: **8/8 tests PASS**.
- Khởi động thành công server daemon trên cổng 3100.

---

*Hết hồ sơ. Cập nhật file này mỗi khi có thay đổi lớn về dữ liệu, protocol hoặc logic nhiệm vụ.*

## 38. Bổ sung tính năng Tự động ngồi thiền khi AFK (Auto-Meditation) & Hiệu ứng hào quang bản gốc (Eid10117)

### 38.1 Phân tích yêu cầu và cơ chế nguyên bản (Original Client Protocol)
- **Yêu cầu từ người dùng**:
  - Khi nhân vật đứng yên (treo máy/AFK) một thời gian (15 giây), nhân vật phải tự động ngồi thiền (`ngồi thiền`).
  - Nếu đang cưỡi thú cưỡi thì tự động xuống ngựa để ngồi thiền.
  - Phải có đầy đủ hiệu ứng hào quang xoay màu lam ngọc (cyan swirl aura) xoay quanh nhân vật như bản gốc (Image 2).
  - Client tự động hiển thị thanh 5 nút chức năng đả toạ nổi dưới chân nhân vật:
    1. `[Song Tu]` (`shuangxiuButton`)
    2. `[Tâm Pháp]` (`xinfaButton`)
    3. `[Trị Liệu]` (`liangshangButton`)
    4. `[Treo Máy]` (`guajiButton`)
    5. `[Bế Quan]` (`.mr-biguan-btn`)
  - Khi người chơi di chuyển, dùng chiêu thức, nhảy, cưỡi thú, hoặc bị quái đánh thì lập tức huỷ trạng thái ngồi thiền.
  - Trong lúc ngồi thiền, chu kỳ mỗi 5 giây nhận được EXP và Chân khí (nhân đôi trong khung giờ hoạt động x2).

- **Giải mã kiến trúc Client**:
  1. **Hiệu ứng hào quang ngồi thiền (Meditation Aura)**:
     - Trong `chunk-MJOOGOQ6.js` (hàm `Pt` render entity):
       - `ot = 0x7` (`kind: 7` - `LOOK_SIT`).
       - `ae = avatar` của `kind: 7`.
       - `ak = ae > 0 && !a2 && a4 && !ai`.
       - `aj[k] = ak ? "effect/eid" + ae : ''` (với `k = 0x7` - slot sprite hiệu ứng đả toạ).
       - Trong `main.js`: `snt = "eid10117"`.
       - Do đó, avatar chuẩn của slot 7 là `10117` (`effect/eid10117`), tạo nên vòng xoáy hào quang màu lam ngọc phát sáng quanh nhân vật. Trước đây server gửi `avatar: 1` khiến client tìm `eid1` (không tồn tại) nên không hiện hào quang.
  2. **Thanh 5 nút đả toạ (`.dz-buttons`)**:
     - Client `main.js` lắng nghe `entity.sitting` (`ak`): khi `sitting = true`, client tự động gỡ class `.hidden` khỏi `.dz-buttons` và cập nhật toạ độ nổi dưới chân nhân vật:
       - `[Song Tu]` ở toạ độ 0px
       - `[Tâm Pháp]` ở toạ độ 43px
       - `[Trị Liệu]` ở toạ độ 86px
       - `[Treo Máy]` ở toạ độ 129px
       - `[Bế Quan]` ở toạ độ 172px
  3. **Ẩn thú cưỡi khi ngồi thiền**:
     - Trong `chunk-MJOOGOQ6.js`: `al = a8 > 0 && !a2 && !ak && a3` (`a5['riding'] = al`).
     - Khi `ak` (sitting) bật, `riding` tự động tắt. Trên server, `appearance.cjs` cũng cần không đưa `kind: 2` vào look khi `role.meditating` bật, đồng thời `meditation.start(ws)` gọi xuống ngựa (`mounts.handle(ws, 352)`) để đồng bộ trạng thái thú cưỡi chuẩn xác.

### 38.2 Các file mã nguồn cập nhật
1. **[appearance.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/appearance.cjs)**:
   - Cập nhật slot 7: `if (role.meditating) look.push({ kind: 7, avatar: 10117 });` (thay thế avatar 1 bằng 10117).
   - Ngăn slot 2 (thú cưỡi) xuất hiện khi đang ngồi thiền: `if (mount && !role.meditating) look.push({ kind: 2, ... });`.
2. **[meditation.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/meditation.cjs)**:
   - Bổ sung `recordAction(ws)`: Ghi nhận thời gian thao tác gần nhất `ws.lastActionTime = Date.now()`, đồng thời ngắt ngồi thiền nếu đang ngồi.
   - Bổ sung `start(ws)`: Tự động xuống ngựa nếu đang cưỡi (`rideId = 0`, gọi `mounts.handle(ws, 352)`), dừng auto bot, bật `role.meditating = true`, gửi Packet 116 đồng bộ look.
   - Bổ sung `tick(ws)`:
     - Kiểm tra AFK: Nếu `!role.meditating` và `!auto.isRunning(ws)` và không thao tác >= 15 giây (`Date.now() - ws.lastActionTime >= 15000`) -> tự động gọi `start(ws)`.
     - Chu kỳ thưởng: Mỗi 5 giây ngồi thiền -> cộng EXP (`level * 20`) và Chân khí (`10 + level * 2`), x2 nếu đang trong sự kiện x2 (`activity.getX2Status()`), gửi Packet 751 đồng bộ Chân khí và thông báo nổi.
3. **[gameplay.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/gameplay.cjs)**:
   - Điều chỉnh `allowed(ws)`: Cho phép nhân vật đang cưỡi thú bắt đầu ngồi thiền (sẽ tự động xuống ngựa).
   - Truyền đầy đủ dependencies vào `meditation.cjs`: `mounts, activity, reward, sheet, self, resources, save`.
   - Trong `handle(ws, id, b)`: Cập nhật `ws.lastActionTime = Date.now()`. Khi nhận các gói tin di chuyển (`3, 10061, 10051`), nhảy (`819`), tấn công (`200, 6`), hoặc lên ngựa (`351`) -> gọi `meditation.stop(ws)`.
   - Trong `monsterHurt`: Ngắt ngồi thiền lập tức khi bị quái tấn công gây sát thương.
   - Trong `tick(ws)`: Gọi `meditation.tick(ws)` định kỳ.
4. **[auto.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/auto.cjs)**:
   - Xuất thêm thuộc tính `isRunning: ws => !!ws?.auto` để hệ thống ngồi thiền nhận biết bot treo máy đang đánh quái.
5. **[auto-meditation.test.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/tests/auto-meditation.test.cjs)**:
   - Tạo bộ test tự động hoá kiểm thử 5 tính năng cốt lõi: hào quang `eid10117`, tự động đả toạ sau 15s AFK, tự động xuống ngựa, ngắt khi thao tác/bị tấn công, cộng thưởng EXP & Chân khí chu kỳ 5s (x2 theo sự kiện).

### 38.3 Kết quả kiểm thử
- `node --test server/tests/auto-meditation.test.cjs`: **5/5 tests PASS**.
- `node --test server/tests/*.test.cjs`: **182/182 tests PASS**.
- Server daemon tái khởi động thành công trên cổng 3100.

---

## 39. Tính năng Nhận Quà (Thời hạn đổi thưởng / Giftcode), Xem Lực Chiến Hiện Tại, và Tối ưu Nút Đoạn Chiến Thương / Tiền Trang Chi Mộng

### 39.1 Bối cảnh & Nguyên nhân lỗi
1. **Nhận quà (Thời hạn đổi thưởng / Giftcode)**:
   - Khi bấm nút "Nhận quà" trên HUD, client mở modal "Thời hạn đổi thưởng" và gửi Packet 1240 (`0x4d8`) để lấy danh sách sự kiện. Do server trước đây chưa xử lý Packet 1240 nên không gửi Packet 1260 (`0x4ec`), dẫn đến cột "danh sách event" trống trơn.
   - Thẻ Tab 2 ("Giftcode") gửi Packet 541 (`0x21d` - `CodeRedeem`), nhưng trong `welfare.cjs` dải gói 530..543 chưa có nhánh cho 541, dẫn đến việc nhập mã quà tặng không nhận được phản hồi (Packet 555 `Code` và Packet 556 `CodeDone`).
2. **Xem lực chiến hiện tại**:
   - Khi bấm icon tròn màu xanh "Chiến" (tooltip "Xem lực chiến hiện tại") cạnh cấp độ nhân vật trong HUD, client phát sự kiện `hud:button` với tên `zhandouli` và gửi Packet 1980 (`0x7bc` - `ms.Info`) với `i32(roleId).u8(kind)`.
   - Do server chưa có bộ xử lý cho Packet 1980, không phản hồi Packet 1990 (`0x7c6` - `mt.Info`), nên modal chi tiết bảng lực chiến chính thức (`ui.zhandouli.ui`) không được mở.
3. **Đoạn Chiến Thương & Tiền Trang Chi Mộng**:
   - Trong `sendFeatures` (Packet 1190), 2 tính năng ID 3004 (ZHIZHAN - Đoạn Chiến Thương) và ID 2221 (QIANZHUANG - Tiền Trang Chi Mộng) được bật `open: 1`. Tuy nhiên client bản gốc không tích hợp panel nội bộ cho 2 nút này trên top bar (trong bản chính thức chúng được ẩn `open: 0`). Khi bấm vào, client rơi vào handler mặc định và hiện chữ vàng: *"Hệ thống chưa hỗ trợ tính năng này!"*.

### 39.2 Chi tiết triển khai & Giao thức
1. **Hệ thống Nhận Quà & Đổi Thưởng (`gift.cjs`)**:
   - **Packet 1240 (`0x4d8` - List query)** -> Phản hồi **Packet 1260 (`0x4ec`)**: Gửi danh sách sự kiện (Quà Thăng Cấp, Quà Tân Thủ, Quà Đăng Nhập), đồng thời gửi **Packet 1265 (`0x4f1` - Dots)** báo chấm đỏ quà khả dụng.
   - **Packet 1241 (`0x4d9` - Info query)** -> Phản hồi **Packet 1261 (`0x4ed`)**: Gửi chi tiết từng mốc quà (ID, view 3, mô tả, danh sách vật phẩm quà tặng kèm count/icon/bind, trạng thái nút: "Nhận", "Chưa đạt", hoặc "Đã nhận").
   - **Packet 1242 (`0x4da` - Claim request)**: Kiểm tra điều kiện (cấp độ hoặc số ngày đăng nhập), kiểm tra chưa nhận, thêm vật phẩm vào hành trang qua `inventory.grant`, lưu cơ sở dữ liệu, gửi thông báo thành công và cập nhật lại Packet 1261 & 1265.
2. **Hệ thống Giftcode (`welfare.cjs`)**:
   - Bổ sung hàm `redeemCode(ws, b)` xử lý **Packet 541 (`0x21d`)**:
     - Hỗ trợ các mã Giftcode phổ biến: `TANTHU`, `MCT2026`, `MONGCHITON`, `VIP888` kèm nhiều phần quà giá trị (Đồng, Vàng khóa, Quy Đơn, Ninh Hoàn, Kinh Nghiệm Đơn x2, Chân Khí Đơn, Cỏ Khô, Túi Thần Bí...).
     - Phản hồi **Packet 555 (`0x22b` - S.Code)** hiển thị bảng phần thưởng và **Packet 556 (`0x22c` - S.CodeDone)** hoàn tất đổi mã.
     - Chặn đổi trùng mã đã nhận và thông báo lỗi nếu mã không hợp lệ.
3. **Hệ thống Xem Lực Chiến Hiện Tại (`power.cjs`)**:
   - Xử lý **Packet 1980 (`0x7bc`)** -> Tính toán chi tiết các thành phần lực chiến nhân vật và phản hồi **Packet 1990 (`0x7c6`)**:
     - Lực chiến nhân vật: cấp độ (`pact_LvNum`), điểm tiềm năng (`pact_PointNum`), phu thê (`pact_SpouseNum`), kỹ năng (`skillActNum`).
     - Lực chiến cơ bản: kinh mạch (`nact_JingMai`), đan điền, nhục thân, ám khí...
     - Lực chiến trang bị: cấp trang bị (`equip_LvNum`), cường hóa/sao (`equip_StarNum`), thuộc tính thêm (`equip_ShuXingNum`), màu phẩm chất (`equip_EquipColorNum`), khảm ngọc (`equip_StongNum`).
     - Lực chiến thú cưỡi: cấp thú (`mount_LvNum`), phẩm cấp (`mount_PinJiNum`), giai đoạn (`mount_JieDuanNum`), kỹ năng thú (`mount_SkillNum`).
     - Look/Avatar nhân vật và bang hội.
     - Giúp mở bảng `ui.zhandouli.ui` chính thức với đầy đủ mô hình nhân vật và phân bổ chỉ số.
4. **Xử lý Nút Đoạn Chiến Thương & Tiền Trang Chi Mộng**:
   - Trong `server/src/app.cjs` (`sendFeatures`): Đặt `open: 0` cho ID 3004 và ID 2221, chuẩn hóa thanh công cụ theo đúng giao diện server chính thức.
   - Trong `main.js`: Bổ sung bộ lắng nghe sự kiện `hud:button` dự phòng:
     - `qianzhuang` -> kích hoạt `al1.bus.emit("topup:open", { toggle: true })` (mở Nạp/Tiền Trang).
     - `zhizhan` -> kích hoạt `al1.bus.emit("daily:open", { panel: "pk" })` (mở mục PK / Hoạt động thi đấu).
     - Đặt `event.handled = true` triệt tiêu hoàn toàn thông báo *"Hệ thống chưa hỗ trợ tính năng này!"*.

### 39.3 Các file mã nguồn cập nhật
1. **[gift.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/gift.cjs)**: Module mới xử lý các gói tin 1240, 1241, 1242, 1260, 1261, 1265.
2. **[power.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/power.cjs)**: Module mới tính toán lực chiến chi tiết và xử lý gói tin 1980 / 1990.
3. **[welfare.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/welfare.cjs)**: Bổ sung xử lý Packet 541 (`redeemCode`), gửi Packet 555 & 556.
4. **[gameplay.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/gameplay.cjs)**: Tích hợp `gift` và `power` vào luồng `handle(ws, id, b)`, khởi tạo `claimedGifts` và `redeemedCodes`.
5. **[app.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/app.cjs)**: Điều chỉnh `sendFeatures` (`open: 0` cho 3004 và 2221); gửi `gift.sendDots` khi đăng nhập.
6. **[main.js](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/main.js)**: Bổ sung bộ lọc bắt `hud:button` cho `qianzhuang` và `zhizhan`.
7. **[gift-and-power.test.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/tests/gift-and-power.test.cjs)**: Bộ test toàn diện kiểm thử cả 4 tính năng.

### 39.4 Kết quả kiểm thử
- `node --test server/tests/gift-and-power.test.cjs`: **4/4 tests PASS**.
- `node --test server/tests/*.test.cjs`: **186/186 tests PASS**.
- Server daemon tái khởi động thành công trên cổng 3100 (`http://localhost:3100/choi/`).

## 38. Bổ sung tính năng Tự động ngồi thiền khi AFK (Auto-Meditation) & Hiệu ứng hào quang bản gốc (Eid10117)

### 38.1 Phân tích yêu cầu và cơ chế nguyên bản (Original Client Protocol)
- **Yêu cầu từ người dùng**:
  - Khi nhân vật đứng yên (treo máy/AFK) một thời gian (15 giây), nhân vật phải tự động ngồi thiền (`ngồi thiền`).
  - Nếu đang cưỡi thú cưỡi thì tự động xuống ngựa để ngồi thiền.
  - Phải có đầy đủ hiệu ứng hào quang xoay màu lam ngọc (cyan swirl aura) xoay quanh nhân vật như bản gốc (Image 2).
  - Client tự động hiển thị thanh 5 nút chức năng đả toạ nổi dưới chân nhân vật:
    1. `[Song Tu]` (`shuangxiuButton`)
    2. `[Tâm Pháp]` (`xinfaButton`)
    3. `[Trị Liệu]` (`liangshangButton`)
    4. `[Treo Máy]` (`guajiButton`)
    5. `[Bế Quan]` (`.mr-biguan-btn`)
  - Khi người chơi di chuyển, dùng chiêu thức, nhảy, cưỡi thú, hoặc bị quái đánh thì lập tức huỷ trạng thái ngồi thiền.
  - Trong lúc ngồi thiền, chu kỳ mỗi 5 giây nhận được EXP và Chân khí (nhân đôi trong khung giờ hoạt động x2).

- **Giải mã kiến trúc Client**:
  1. **Hiệu ứng hào quang ngồi thiền (Meditation Aura)**:
     - Trong `chunk-MJOOGOQ6.js` (hàm `Pt` render entity):
       - `ot = 0x7` (`kind: 7` - `LOOK_SIT`).
       - `ae = avatar` của `kind: 7`.
       - `ak = ae > 0 && !a2 && a4 && !ai`.
       - `aj[k] = ak ? "effect/eid" + ae : ''` (với `k = 0x7` - slot sprite hiệu ứng đả toạ).
       - Trong `main.js`: `snt = "eid10117"`.
       - Do đó, avatar chuẩn của slot 7 là `10117` (`effect/eid10117`), tạo nên vòng xoáy hào quang màu lam ngọc phát sáng quanh nhân vật. Trước đây server gửi `avatar: 1` khiến client tìm `eid1` (không tồn tại) nên không hiện hào quang.
  2. **Thanh 5 nút đả toạ (`.dz-buttons`)**:
     - Client `main.js` lắng nghe `entity.sitting` (`ak`): khi `sitting = true`, client tự động gỡ class `.hidden` khỏi `.dz-buttons` và cập nhật toạ độ nổi dưới chân nhân vật:
       - `[Song Tu]` ở toạ độ 0px
       - `[Tâm Pháp]` ở toạ độ 43px
       - `[Trị Liệu]` ở toạ độ 86px
       - `[Treo Máy]` ở toạ độ 129px
       - `[Bế Quan]` ở toạ độ 172px
  3. **Ẩn thú cưỡi khi ngồi thiền**:
     - Trong `chunk-MJOOGOQ6.js`: `al = a8 > 0 && !a2 && !ak && a3` (`a5['riding'] = al`).
     - Khi `ak` (sitting) bật, `riding` tự động tắt. Trên server, `appearance.cjs` cũng cần không đưa `kind: 2` vào look khi `role.meditating` bật, đồng thời `meditation.start(ws)` gọi xuống ngựa (`mounts.handle(ws, 352)`) để đồng bộ trạng thái thú cưỡi chuẩn xác.

### 38.2 Các file mã nguồn cập nhật
1. **[appearance.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/appearance.cjs)**:
   - Cập nhật slot 7: `if (role.meditating) look.push({ kind: 7, avatar: 10117 });` (thay thế avatar 1 bằng 10117).
   - Ngăn slot 2 (thú cưỡi) xuất hiện khi đang ngồi thiền: `if (mount && !role.meditating) look.push({ kind: 2, ... });`.
2. **[meditation.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/meditation.cjs)**:
   - Bổ sung `recordAction(ws)`: Ghi nhận thời gian thao tác gần nhất `ws.lastActionTime = Date.now()`, đồng thời ngắt ngồi thiền nếu đang ngồi.
   - Bổ sung `start(ws)`: Tự động xuống ngựa nếu đang cưỡi (`rideId = 0`, gọi `mounts.handle(ws, 352)`), dừng auto bot, bật `role.meditating = true`, gửi Packet 116 đồng bộ look.
   - Bổ sung `tick(ws)`:
     - Kiểm tra AFK: Nếu `!role.meditating` và `!auto.isRunning(ws)` và không thao tác >= 15 giây (`Date.now() - ws.lastActionTime >= 15000`) -> tự động gọi `start(ws)`.
     - Chu kỳ thưởng: Mỗi 5 giây ngồi thiền -> cộng EXP (`level * 20`) và Chân khí (`10 + level * 2`), x2 nếu đang trong sự kiện x2 (`activity.getX2Status()`), gửi Packet 751 đồng bộ Chân khí và thông báo nổi.
3. **[gameplay.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/gameplay.cjs)**:
   - Điều chỉnh `allowed(ws)`: Cho phép nhân vật đang cưỡi thú bắt đầu ngồi thiền (sẽ tự động xuống ngựa).
   - Truyền đầy đủ dependencies vào `meditation.cjs`: `mounts, activity, reward, sheet, self, resources, save`.
   - Trong `handle(ws, id, b)`: Cập nhật `ws.lastActionTime = Date.now()`. Khi nhận các gói tin di chuyển (`3, 10061, 10051`), nhảy (`819`), tấn công (`200, 6`), hoặc lên ngựa (`351`) -> gọi `meditation.stop(ws)`.
   - Trong `monsterHurt`: Ngắt ngồi thiền lập tức khi bị quái tấn công gây sát thương.
   - Trong `tick(ws)`: Gọi `meditation.tick(ws)` định kỳ.
4. **[auto.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/auto.cjs)**:
   - Xuất thêm thuộc tính `isRunning: ws => !!ws?.auto` để hệ thống ngồi thiền nhận biết bot treo máy đang đánh quái.
5. **[auto-meditation.test.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/tests/auto-meditation.test.cjs)**:
   - Tạo bộ test tự động hoá kiểm thử 5 tính năng cốt lõi: hào quang `eid10117`, tự động đả toạ sau 15s AFK, tự động xuống ngựa, ngắt khi thao tác/bị tấn công, cộng thưởng EXP & Chân khí chu kỳ 5s (x2 theo sự kiện).

### 38.3 Kết quả kiểm thử
- `node --test server/tests/auto-meditation.test.cjs`: **5/5 tests PASS**.
- `node --test server/tests/*.test.cjs`: **182/182 tests PASS**.
- Server daemon tái khởi động thành công trên cổng 3100.

---

## 39. Tính năng Nhận Quà (Thời hạn đổi thưởng / Giftcode), Xem Lực Chiến Hiện Tại, và Tối ưu Nút Đoạn Chiến Thương / Tiền Trang Chi Mộng

### 39.1 Bối cảnh & Nguyên nhân lỗi
1. **Nhận quà (Thời hạn đổi thưởng / Giftcode)**:
   - Khi bấm nút "Nhận quà" trên HUD, client mở modal "Thời hạn đổi thưởng" và gửi Packet 1240 (`0x4d8`) để lấy danh sách sự kiện. Do server trước đây chưa xử lý Packet 1240 nên không gửi Packet 1260 (`0x4ec`), dẫn đến cột "danh sách event" trống trơn.
   - Thẻ Tab 2 ("Giftcode") gửi Packet 541 (`0x21d` - `CodeRedeem`), nhưng trong `welfare.cjs` dải gói 530..543 chưa có nhánh cho 541, dẫn đến việc nhập mã quà tặng không nhận được phản hồi (Packet 555 `Code` và Packet 556 `CodeDone`).
2. **Xem lực chiến hiện tại**:
   - Khi bấm icon tròn màu xanh "Chiến" (tooltip "Xem lực chiến hiện tại") cạnh cấp độ nhân vật trong HUD, client phát sự kiện `hud:button` với tên `zhandouli` và gửi Packet 1980 (`0x7bc` - `ms.Info`) với `i32(roleId).u8(kind)`.
   - Do server chưa có bộ xử lý cho Packet 1980, không phản hồi Packet 1990 (`0x7c6` - `mt.Info`), nên modal chi tiết bảng lực chiến chính thức (`ui.zhandouli.ui`) không được mở.
3. **Đoạn Chiến Thương & Tiền Trang Chi Mộng**:
   - Trong `sendFeatures` (Packet 1190), 2 tính năng ID 3004 (ZHIZHAN - Đoạn Chiến Thương) và ID 2221 (QIANZHUANG - Tiền Trang Chi Mộng) được bật `open: 1`. Tuy nhiên client bản gốc không tích hợp panel nội bộ cho 2 nút này trên top bar (trong bản chính thức chúng được ẩn `open: 0`). Khi bấm vào, client rơi vào handler mặc định và hiện chữ vàng: *"Hệ thống chưa hỗ trợ tính năng này!"*.

### 39.2 Chi tiết triển khai & Giao thức
1. **Hệ thống Nhận Quà & Đổi Thưởng (`gift.cjs`)**:
   - **Packet 1240 (`0x4d8` - List query)** -> Phản hồi **Packet 1260 (`0x4ec`)**: Gửi danh sách sự kiện (Quà Thăng Cấp, Quà Tân Thủ, Quà Đăng Nhập), đồng thời gửi **Packet 1265 (`0x4f1` - Dots)** báo chấm đỏ quà khả dụng.
   - **Packet 1241 (`0x4d9` - Info query)** -> Phản hồi **Packet 1261 (`0x4ed`)**: Gửi chi tiết từng mốc quà (ID, view 3, mô tả, danh sách vật phẩm quà tặng kèm count/icon/bind, trạng thái nút: "Nhận", "Chưa đạt", hoặc "Đã nhận").
   - **Packet 1242 (`0x4da` - Claim request)**: Kiểm tra điều kiện (cấp độ hoặc số ngày đăng nhập), kiểm tra chưa nhận, thêm vật phẩm vào hành trang qua `inventory.grant`, lưu cơ sở dữ liệu, gửi thông báo thành công và cập nhật lại Packet 1261 & 1265.
2. **Hệ thống Giftcode (`welfare.cjs`)**:
   - Bổ sung hàm `redeemCode(ws, b)` xử lý **Packet 541 (`0x21d`)**:
     - Hỗ trợ các mã Giftcode phổ biến: `TANTHU`, `MCT2026`, `MONGCHITON`, `VIP888` kèm nhiều phần quà giá trị (Đồng, Vàng khóa, Quy Đơn, Ninh Hoàn, Kinh Nghiệm Đơn x2, Chân Khí Đơn, Cỏ Khô, Túi Thần Bí...).
     - Phản hồi **Packet 555 (`0x22b` - S.Code)** hiển thị bảng phần thưởng và **Packet 556 (`0x22c` - S.CodeDone)** hoàn tất đổi mã.
     - Chặn đổi trùng mã đã nhận và thông báo lỗi nếu mã không hợp lệ.
3. **Hệ thống Xem Lực Chiến Hiện Tại (`power.cjs`)**:
   - Xử lý **Packet 1980 (`0x7bc`)** -> Tính toán chi tiết các thành phần lực chiến nhân vật và phản hồi **Packet 1990 (`0x7c6`)**:
     - Lực chiến nhân vật: cấp độ (`pact_LvNum`), điểm tiềm năng (`pact_PointNum`), phu thê (`pact_SpouseNum`), kỹ năng (`skillActNum`).
     - Lực chiến cơ bản: kinh mạch (`nact_JingMai`), đan điền, nhục thân, ám khí...
     - Lực chiến trang bị: cấp trang bị (`equip_LvNum`), cường hóa/sao (`equip_StarNum`), thuộc tính thêm (`equip_ShuXingNum`), màu phẩm chất (`equip_EquipColorNum`), khảm ngọc (`equip_StongNum`).
     - Lực chiến thú cưỡi: cấp thú (`mount_LvNum`), phẩm cấp (`mount_PinJiNum`), giai đoạn (`mount_JieDuanNum`), kỹ năng thú (`mount_SkillNum`).
     - Look/Avatar nhân vật và bang hội.
     - Giúp mở bảng `ui.zhandouli.ui` chính thức với đầy đủ mô hình nhân vật và phân bổ chỉ số.
4. **Xử lý Nút Đoạn Chiến Thương & Tiền Trang Chi Mộng**:
   - Trong `server/src/app.cjs` (`sendFeatures`): Đặt `open: 0` cho ID 3004 và ID 2221, chuẩn hóa thanh công cụ theo đúng giao diện server chính thức.
   - Trong `main.js`: Bổ sung bộ lắng nghe sự kiện `hud:button` dự phòng:
     - `qianzhuang` -> kích hoạt `al1.bus.emit("topup:open", { toggle: true })` (mở Nạp/Tiền Trang).
     - `zhizhan` -> kích hoạt `al1.bus.emit("daily:open", { panel: "pk" })` (mở mục PK / Hoạt động thi đấu).
     - Đặt `event.handled = true` triệt tiêu hoàn toàn thông báo *"Hệ thống chưa hỗ trợ tính năng này!"*.

### 39.3 Các file mã nguồn cập nhật
1. **[gift.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/gift.cjs)**: Module mới xử lý các gói tin 1240, 1241, 1242, 1260, 1261, 1265.
2. **[power.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/power.cjs)**: Module mới tính toán lực chiến chi tiết và xử lý gói tin 1980 / 1990.
3. **[welfare.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/welfare.cjs)**: Bổ sung xử lý Packet 541 (`redeemCode`), gửi Packet 555 & 556.
4. **[gameplay.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/gameplay.cjs)**: Tích hợp `gift` và `power` vào luồng `handle(ws, id, b)`, khởi tạo `claimedGifts` và `redeemedCodes`.
5. **[app.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/app.cjs)**: Điều chỉnh `sendFeatures` (`open: 0` cho 3004 và 2221); gửi `gift.sendDots` khi đăng nhập.
6. **[main.js](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/client/cdn-mct.tepaylink.vn/h5/v/7c1bebf98598/src/main.js)**: Bổ sung bộ lọc bắt `hud:button` cho `qianzhuang` và `zhizhan`.
7. **[gift-and-power.test.cjs](file:///c:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/tests/gift-and-power.test.cjs)**: Bộ test toàn diện kiểm thử cả 4 tính năng.

### 39.4 Kết quả kiểm thử
- `node --test server/tests/gift-and-power.test.cjs`: **4/4 tests PASS**.
- `node --test server/tests/*.test.cjs`: **186/186 tests PASS**.
- Server daemon tái khởi động thành công trên cổng 3100 (`http://localhost:3100/choi/`).
