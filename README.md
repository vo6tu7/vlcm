<div align="center">

# 🗡️ Võ Lâm Con Mẹ - Local Runtime

**Server game chạy được trên máy bạn. Không VPS, không "liên hệ admin".**

![Node](https://img.shields.io/badge/Node.js-22.x-339933?logo=node.js&logoColor=white)
![Tests](https://img.shields.io/badge/tests-783%20passing-2ea043)
![Scenes](https://img.shields.io/badge/scenes-144-1f6feb)
![Deps](https://img.shields.io/badge/deps-ws%20%7C%20mysql2%20%7C%20redis-6e7681)
![Visibility](https://img.shields.io/badge/repo-public-2ea043?logo=github)

<br>

<a href="https://www.facebook.com/cham.ne.539049/"><img src="https://img.shields.io/badge/Facebook-cham.ne.539049-1877F2?style=for-the-badge&logo=facebook&logoColor=white" alt="Facebook" height="32"></a>
&nbsp;
<a href="https://discord.com/users/530711965899948033"><img src="https://img.shields.io/badge/Discord-chammmmm-5865F2?style=for-the-badge&logo=discord&logoColor=white" alt="Discord: chammmmm" height="32"></a>

</div>

> **TL;DR** — `npm install --omit=dev && npm start`, rồi mở <http://127.0.0.1:3100/choi/>. Xong. Phần còn lại là để đọc khi rảnh.

> ⚠️ Dự án cá nhân, làm để học giao thức mạng và lập trình server game. Không liên kết, không đại diện cho nhà phát hành game gốc.

---

## 🍜 Chuyện là thế này

Bạn có một client game chạy trên trình duyệt. Nó nói chuyện với server bằng mấy gói tin nhị phân, và server đó thì… không còn nữa.

Repo này là nỗ lực dựng lại phía server đó: nhận WebSocket, giải mã từng gói tin, rồi giả vờ mình là server thật — đủ giống để client tin, đủ tử tế để không ai mất dữ liệu.

Kết quả sau một thời gian:

- **56 file nguồn**, ~8.800 dòng, không framework, không build step. Sửa file → chạy lại → thấy kết quả.
- **144 cảnh**, 65 bản đồ, 507 nhiệm vụ, 848 kỹ năng, 4.492 vật phẩm — dữ liệu tách khỏi logic.
- **783 test** tự động, trong đó nhiều test mở server thật rồi bắt tay bằng gói tin thật, chứ không phải mock cho vui.

Nguyên tắc sống còn: **không tin client**. Client nói "tôi ở toạ độ X" thì server vẫn phải tự đi bộ kiểm tra từng ô.

---

## ✨ Có gì trong này?

| | Hệ thống | Bạn được gì |
|---|---|---|
| 🚶 | **Di chuyển** | Đi bộ có xác thực từng ô, chống teleport và xuyên tường, nhảy, cổng chuyển cảnh |
| ⚔️ | **Chiến đấu** | 848 kỹ năng, chí mạng/né tránh, độc theo thời gian, đẩy lùi, điểm huyệt, hồi máu đơn và quần thể |
| 👹 | **Quái & Boss** | Sinh quái theo dữ liệu gốc, AI đuổi đánh, hồi sinh đúng kiểu AOI, boss đánh đau gấp đôi và thưởng 5× EXP |
| 📜 | **Nhiệm vụ** | 507 nhiệm vụ, mục tiêu giết/nói chuyện/thu thập, quái spawn theo mục tiêu, đồ rơi theo nhiệm vụ |
| 🎒 | **Trang bị & túi** | 4.492 vật phẩm, bind, cường hóa, khảm ngọc, tooltip mô tả đầy đủ |
| 🐎 | **Thú cưỡi** | Bắt thú, chuồng, phẩm cấp, kỹ năng thú, chế Long Đan, ngựa hoang vài bản đồ |
| 🏯 | **Phó bản** | 5 phó bản chuẩn, giới hạn lượt/ngày, vào theo tổ đội, cổng xác nhận hai bước |
| 💬 | **Xã hội** | Bang hội, tổ đội, bạn bè, chat kênh/thế giới, voice chat |
| 💍 | **Hôn nhân** | Cầu hôn, kết hôn, 4 kỹ năng đôi lứa, ly hôn (có phí, đúng chất) |
| 🤝 | **Giao dịch & thư** | Trade P2P khoá–xác nhận–hoán đổi nguyên tử, ghi bền trước khi trả kết quả; mail đính kèm |
| 🧘 | **Tu luyện** | Kinh mạch, bế quan, đả toạ AFK tự động, chân khí, nâng cấp võ công |
| 🎁 | **Phúc lợi** | Điểm danh tháng, quà online, giftcode, thành tựu, danh hiệu, xếp hạng |
| 📊 | **Vận hành** | `/healthz`, metrics, checkpoint JSON/MySQL, session Redis, giới hạn tần suất gói tin |

---

## 🏗️ Bên trong có gì

```text
runtime/
├── server/
│   ├── index.cjs            # điểm khởi động (npm start)
│   ├── src/
│   │   ├── app.cjs          # HTTP + WebSocket + vòng đời server
│   │   ├── gameplay/        # 37 module: combat, nhiệm vụ, túi, thú, phó bản...
│   │   ├── movement/        # đi bộ có xác thực, nhảy, hiệu ứng bay
│   │   ├── world/           # cảnh, vùng nhìn thấy (AOI)
│   │   ├── network/         # mã hoá gói tin, giới hạn băng thông
│   │   ├── session/         # phiên đăng nhập (memory/Redis)
│   │   ├── persistence/     # checkpoint, ghi trạng thái
│   │   ├── database/        # MySQL
│   │   └── monitoring/      # health + metrics
│   ├── data/                # 507 nhiệm vụ, 848 kỹ năng, thành tựu, thú
│   ├── tests/               # 108 file test, 783 test
│   └── storage/             # state.json + backups (không commit)
├── client/                  # client gốc + trang /choi/ (152 MB, đi kèm repo)
├── resolved-data/           # 144 cảnh, 65 bản đồ, quái, vật phẩm
├── reports/                 # báo cáo từng giai đoạn + log kiểm thử
└── scripts/                 # công cụ phân tích, chụp dữ liệu gốc
```

Bốn câu thần chú khi đọc code trong này:

1. **Gói tin là hợp đồng.** Sai độ dài là đóng kết nối, không đoán mò.
2. **Không tin client.** Toạ độ, mục tiêu, số lượng đồ, điều kiện nhiệm vụ — kiểm lại hết.
3. **Ghi bền có thứ tự.** Một writer duy nhất, revision không vượt nhau. Giao dịch quan trọng thì `await` ghi xong mới trả kết quả.
4. **Test bằng giao thức thật.** Mở server, bắt tay, gửi binary y như client. Mock chỉ để test mock.

---

## 🚀 Chạy thử (khoảng 3 phút)

**Cần:** Node.js ≥ 22, npm ≥ 10. Hết. Không cần Docker, không cần MySQL (trừ khi bạn thích).

```bash
npm install --omit=dev    # chỉ cần chạy server: nhẹ, không tải trình duyệt
npm start
```

Mở <http://127.0.0.1:3100/choi/>. Tài khoản local **chỉ cần tên** — không mật khẩu, không email, không xác minh danh tính. Gõ đại cái tên rồi vào chơi.

> 💡 `playwright` nằm ở `devDependencies` vì nó chỉ phục vụ script chụp dữ liệu gốc và một test UI. Cài đầy đủ bằng `npm install` sẽ tải thêm trình duyệt điều khiển (~300 MB) — chỉ làm khi bạn thật sự cần.

### Về thư mục `client/`

`client/` (152 MB, ~5.900 file) **đi kèm repo**, nên clone xong là chạy được ngay, không phải đi xin link tải:

```text
client/
├── cdn-mct.tepaylink.vn/h5/    # script, âm thanh, hình ảnh, skin
└── h5.mongchiton.vn/           # trang đăng nhập + /choi/
```

Vì là tài nguyên nhị phân nên lần clone đầu sẽ lâu hơn bình thường. Nếu chỉ muốn phần code:

```bash
git clone --depth 1 --filter=blob:none --sparse https://github.com/vo6tu7/vlcm.git
cd vlcm && git sparse-checkout set server resolved-data scripts
```

### Chạy instance riêng (để nghịch mà không phá state chính)

```bash
PORT=32180 STATE_FILE=/tmp/mct-staging.json node server/index.cjs
```

### Kiểm tra server còn sống

```bash
curl http://127.0.0.1:3100/healthz
```

```json
{
  "ok": true,
  "connections": 0,
  "storage": { "database": "json", "sessions": "memory" },
  "persistence": { "dirtyRevision": 0, "savedRevision": 0, "error": null }
}
```

---

## ⚙️ Vặn núm

Không có dotenv, không có file cấu hình bí ẩn. Export biến môi trường là xong.

| Biến | Mặc định | Nói thẳng ra là |
|---|---|---|
| `PORT` | `3100` | Cổng HTTP/WebSocket |
| `HOST` | `127.0.0.1` | Bind địa chỉ nào. `0.0.0.0` nếu muốn cả nhà vào chơi |
| `STATE_FILE` | `server/storage/state.json` | File trạng thái khi chạy JSON |
| `SESSION_TTL_MS` | `3600000` | Token sống bao lâu |
| `MAX_CONNECTIONS` | `500` | Kết nối đồng thời tối đa |
| `PACKET_RATE` / `PACKET_BURST` | `200` / `400` | Giới hạn gói tin mỗi giây |
| `MAX_BUFFERED_BYTES` | `1048576` | Ngưỡng chống slow-consumer |
| `SAVE_INTERVAL_MS` | `1000` | Bao lâu ghi state một lần |
| `MYSQL_URL` | — | Bật MySQL làm nguồn chính |
| `REDIS_URL` | — | Lưu session bằng Redis |
| `ADMIN_SHUTDOWN_TOKEN` | — | Bí mật riêng cho `POST /api/admin/shutdown`. Không đặt = tắt hẳn |
| `TRAINING_DUMMY` | — | `1` để bật Mộc Nhân luyện công (đánh cho vui, không ai chết) |

Dùng MySQL thì chạy migration trước, đừng hỏi tại sao bảng không có:

```bash
npm run db:migrate
npm run db:import
```

---

## 🧪 Kiểm thử

```bash
npm test                                           # toàn bộ: 783 test / 108 file
node --test server/tests/ground-network.test.cjs   # một file, khi cần soi kỹ
```

Trạng thái hiện tại (cài đầy đủ):

```text
# tests 783
# pass 783
# fail 0
```

Cài gọn bằng `--omit=dev` thì 770 test vẫn chạy, **1 test UI tự bỏ qua** (test render mail bằng trình duyệt thật cần `playwright`). Không đỏ, chỉ ngồi ngoài.

| Tầng | Ví dụ |
|---|---|
| Đơn vị | `collision`, `timing`, `effects`, `progression` |
| Giao thức | `protocol`, `mail-wire`, `trade-network`, `instance-network` |
| Tích hợp app thật | `death-network`, `logout-security`, `admin-shutdown` |
| Bảo mật | `achievement-claim-security`, `death-default-deny`, `voice-network-security` |

783 test không phải để khoe số. Mà vì bug thích nấp ở đúng chỗ không ai nhìn.

---

## 🐛 Những con bug đã bị bắt

### Giai đoạn 2026-12-03 — ngày `app.cjs` bị tráo

`server/src/app.cjs` bị ghi đè bằng một bản cũ hơn (636 dòng thay vì 703). Một file. Sáu giai đoạn vá bay theo nó. Hai mươi test đỏ.

| Triệu chứng | Nguyên nhân | Xử lý |
|---|---|---|
| Đi xuyên tường, Stop teleport tới toạ độ bất kỳ | `app.cjs` quên gọi `movement/ground.cjs`, ghi thẳng toạ độ cuối | Khôi phục xác thực từng ô + tiến theo thời gian |
| `POST /api/admin/shutdown` tắt server, không cần ai cho phép | Mất khối kiểm tra `ADMIN_SHUTDOWN_TOKEN` | 404 khi chưa cấu hình, 403 khi sai, so sánh `timingSafeEqual` |
| Logout xong token cũ vẫn dùng được | Mất route `logout/forget`, session không bị thu hồi | Thu hồi đúng token, đóng socket cùng token (1008) |
| Login chen giữa lúc logout vẫn vào được | Đọc session một lần rồi tin luôn | Đọc lại session sau `await`, huỷ nếu đã bị thu hồi |
| Hộp thoại hồi sinh tự đóng khi login lúc đang chết | Thiếu S111 trước S680 | Gọi `death()` khi vào cảnh để xác hiện trước hộp thoại |
| Giao dịch C870 không sang tay đồ | Thiếu `persist` nên cam kết không được ghi bền | Truyền `persist` (save + flush) vào trade |
| Vào phó bản bỏ qua kiểm tra cấp/lượt | Cổng map chuyển cảnh trực tiếp | Chặn ở `10051`, bắt buộc qua C651 |
| Mỗi lần chạy test đẻ thêm file rác | Test ghi `STATE_FILE` vào `server/storage`, checkpoint ghi lại sau khi unlink | Chuyển sang `os.tmpdir()` |

Bài học rút ra: **không có git thì không có gì là thật.** Giờ có rồi.

### Các giai đoạn trước đó

| Nhóm | Chuyện gì đã xảy ra |
|---|---|
| Nhiệm vụ | 69 nhiệm vụ/70 mục tiêu giết thiếu điểm spawn → sinh quái theo mục tiêu; 3 vật phẩm nhiệm vụ không có nguồn → bổ sung shop/drop |
| Vật phẩm | Bật mô tả cho cả 4.492 vật phẩm; dược phẩm hồi sinh lực/nội lực/thể lực/chân khí/EXP hoạt động thật |
| Chiến đấu | Thêm rule riêng cho kỹ năng hỗ trợ, trị liệu quần thể, đẩy lùi, điểm huyệt, rút độc |
| Xã hội | Hoàn thiện hôn nhân + 4 kỹ năng đôi lứa, trade P2P, mail, voice chat |
| Giao diện | Tooltip vật phẩm, thanh công cụ, banner sự kiện, hộp thoại thành tựu, hiệu ứng đả toạ `eid10117` |

---

## 📡 Giao thức (dành cho người tò mò)

WebSocket tại `/ws`, khung nhị phân `[u16 length][i32 packetId][body]`. Gói đầu tiên là hello (id `1`) chứa token và role id.

| Gói | Chiều | Nói gì |
|---|---|---|
| `1` / `101` / `102` | vào / ra | Đăng nhập, xác nhận, vào cảnh |
| `2` / `103` / `104` | vào / ra | Sẵn sàng, entity vào/ra vùng nhìn |
| `3` / `10061` / `10051` | vào | Stop, Walk, cổng chuyển cảnh |
| `105` / `106` / `107` | ra | Đồng bộ bước đi, dừng, hiệu chỉnh vị trí |
| `108` / `112` | ra | Chat, thông báo nổi |
| `109` / `110` / `111` / `115` | ra | Sát thương, thanh máu, tử vong, hồi sinh |
| `210` / `211` / `1212` | ra | Danh mục kỹ năng, trạng thái học, bảng nâng cấp |
| `680` / `657` | ra / vào | Hộp thoại hồi sinh và lựa chọn hồi sinh |

Đi bộ thì thế này: `10061` chỉ **khai báo đường đi dự kiến**, server duyệt từng ô rồi tiến dần theo thời gian; `3` chỉ được dừng trên đường đã xác thực. Lệch là server gửi `107` kéo về chỗ đúng — client không cãi được.

---

## 🚧 Còn thiếu gì

Nói trước cho khỏi bấm rồi thắc mắc:

| Hạng mục | Tình trạng |
|---|---|
| Thú đặc biệt (packet `1346`) | Chưa có dữ liệu, bấm vào chỉ ra thông báo |
| Bảng xếp hạng `504` / `506` | Mới có Đẳng cấp và Tài phú |
| Phó bản `653` / `656` / `658` | Chưa giải mã payload thưởng/thoát |
| Hôn nhân `882/884/891/893/897` | Chưa có shop cặp đôi, thì thầm, phi hành đôi |
| Nhiệm vụ ngày/tuần `3001` / `3002` | Danh mục rỗng, NPC chỉ hiện dấu cho vui |
| EXP / đồng / drop | Công thức local, chưa phải bảng thưởng gốc |

Không phải "hỏng" — chỉ là chưa làm tới. Vòng lặp chính thì chạy đủ.

---

## 🖥️ Chạy 24/7

```bash
sudo systemctl enable --now mongchiton
sudo systemctl status mongchiton
journalctl -u mongchiton -f
```

Service dùng cổng 3100; Nginx (nếu có) chuyển HTTP và WebSocket về `127.0.0.1:3100`.

- **Sao lưu:** `server/storage/backups/` giữ bản trước mỗi thay đổi lớn, hoặc chụp tay bằng `node server/scripts/backup-state.cjs`.
- **Tắt server:** `SIGTERM`/`SIGINT` lưu state rồi đóng gọn gàng.
- **Tắt từ xa:** chỉ khi đã đặt `ADMIN_SHUTDOWN_TOKEN`, và nhớ đừng để lộ token cho client.

---

## ⚖️ Miễn trừ

Dự án phục vụ mục đích học tập, nghiên cứu giao thức mạng và lập trình server game. Toàn bộ tài nguyên hình ảnh, âm thanh, nội dung game thuộc bản quyền của chủ sở hữu gốc và **không** được dùng cho mục đích thương mại. Nếu bạn là chủ sở hữu và muốn gỡ nội dung, cứ mở issue — mình xử lý ngay.

---

<div align="center">

**Chúc chơi vui. Nhớ commit thường xuyên.** 🫡

<sub>Dựng bởi **Tank** · bug & góp ý → <a href="https://www.facebook.com/cham.ne.539049/">Facebook</a> · cãi nhau trực tiếp → <a href="https://discord.com/users/530711965899948033">Discord <code>chammmmm</code></a></sub>

</div>
