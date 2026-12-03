<div align="center">

# Mộng Chí Tôn — Local Runtime

**Server game Mộng Chí Tôn chạy độc lập trên máy, tái dựng từ giao thức của client gốc**

![Node](https://img.shields.io/badge/Node.js-22.x-339933?logo=node.js&logoColor=white)
![Tests](https://img.shields.io/badge/tests-771%20passing-2ea043)
![Scenes](https://img.shields.io/badge/scenes-144-1f6feb)
![Dependencies](https://img.shields.io/badge/deps-ws%20%7C%20mysql2%20%7C%20redis-6e7681)
![Visibility](https://img.shields.io/badge/repo-private-8b949e?logo=github)

</div>

> **Lưu ý:** đây là dự án cá nhân phục vụ học tập và nghiên cứu giao thức. Không liên kết, không đại diện cho nhà phát triển hay nhà phát hành game gốc.

---

## Giới thiệu

`mongchiton-runtime` là một **server độc lập** cho game Mộng Chí Tôn: nhận kết nối WebSocket từ client gốc, giải mã gói tin nhị phân, mô phỏng lại toàn bộ vòng lặp gameplay — đăng nhập, tạo nhân vật, di chuyển, chiến đấu, nhiệm vụ, thú cưỡi, phó bản, giao dịch, hôn nhân — rồi lưu trạng thái xuống JSON hoặc MySQL.

Mục tiêu của dự án **không phải** sao chép nguyên bản 100%, mà là dựng một runtime **chạy được, kiểm thử được, quan sát được**:

- **Server-authoritative** — tốc độ di chuyển, sát thương, rơi đồ, tiền tệ đều do server quyết định. Client chỉ gửi ý định.
- **Không cần build** — Node.js thuần, không bundler, không transpile. Sửa file là chạy lại.
- **Kiểm thử dày** — 771 test tự động, gồm cả test mở server thật và nói chuyện bằng gói tin thật.
- **Dữ liệu tách khỏi logic** — cảnh, bản đồ, quái, vật phẩm, nhiệm vụ nằm trong `resolved-data/` và `server/data/`.

---

## Tính năng

| Nhóm | Nội dung đã chạy được |
|---|---|
| **Di chuyển** | Walk/Stop xác thực từng ô theo địa hình, chống teleport và đi xuyên tường; nhảy, cổng chuyển scene, hiệu ứng bay |
| **Chiến đấu** | 848 kỹ năng, sát thương theo hệ số, chí mạng/né tránh, DoT, đẩy lùi, điểm huyệt, hồi máu đơn và quần thể |
| **Quái & Boss** | 144 cảnh, sinh quái theo dữ liệu gốc, AI đuổi đánh, hồi sinh bằng leave/enter AOI, boss nhân 2× sát thương và 5× EXP |
| **Nhiệm vụ** | 507 nhiệm vụ, mục tiêu giết/nói chuyện/thu thập, spawn quái theo mục tiêu, drop vật phẩm nhiệm vụ |
| **Trang bị & túi** | 4.492 vật phẩm, bind, cường hóa, khảm ngọc, tooltip mô tả đầy đủ |
| **Thú cưỡi** | Bắt thú, chuồng, phẩm cấp, kỹ năng thú, chế Long Đan, thú hoang nhiều bản đồ |
| **Phó bản** | 5 phó bản chuẩn, giới hạn lượt/ngày, vào theo tổ đội, cổng xác nhận hai bước |
| **Xã hội** | Bang hội, tổ đội, bạn bè, chat kênh/thế giới, voice chat |
| **Hôn nhân** | Cầu hôn, kết hôn, 4 kỹ năng đôi lứa, ly hôn có phí |
| **Giao dịch & thư** | Trade P2P khoá–xác nhận–hoán đổi nguyên tử, ghi bền trước khi trả kết quả; mail đính kèm |
| **Tu luyện** | Kinh mạch, bế quan, đả toạ AFK tự động, chân khí, nâng cấp võ công |
| **Phúc lợi** | Điểm danh tháng, quà online, giftcode, thành tựu, danh hiệu, xếp hạng |
| **Vận hành** | `/healthz`, metrics, checkpoint JSON/MySQL, session Redis, giới hạn tần suất gói tin |

---

## Kiến trúc

```text
mongchiton-runtime/
├── server/
│   ├── index.cjs            # Điểm khởi động (npm start)
│   ├── src/
│   │   ├── app.cjs          # HTTP + WebSocket + vòng đời server
│   │   ├── gameplay/        # 37 module: combat, nhiệm vụ, túi, thú, phó bản...
│   │   ├── movement/        # Đi bộ có xác thực, nhảy, hiệu ứng bay
│   │   ├── world/           # Scene, vùng nhìn thấy (AOI)
│   │   ├── network/         # Mã hoá gói tin, giới hạn băng thông
│   │   ├── session/         # Phiên đăng nhập (memory/Redis)
│   │   ├── persistence/     # Checkpoint, ghi trạng thái
│   │   ├── database/        # MySQL
│   │   └── monitoring/      # Health + metrics
│   ├── data/                # 507 nhiệm vụ, 848 kỹ năng, thành tựu, thú
│   ├── tests/               # 98 file test, 771 test
│   └── storage/             # state.json + backups (không commit)
├── client/                  # Client gốc + trang /choi/ (152 MB, đi kèm repo)
├── resolved-data/           # 144 cảnh, 65 bản đồ, quái, vật phẩm
├── reports/                 # Báo cáo từng giai đoạn + log kiểm thử
└── scripts/                 # Công cụ phân tích, chụp dữ liệu gốc
```

**Nguyên tắc thiết kế**

1. **Gói tin là hợp đồng.** Mỗi handler nhận `Buffer`, kiểm tra độ dài trước khi đọc — sai độ dài là đóng kết nối, không đoán.
2. **Không tin client.** Toạ độ, mục tiêu, số lượng vật phẩm, điều kiện nhiệm vụ đều kiểm lại ở server.
3. **Ghi bền có thứ tự.** `Checkpoint` là writer duy nhất, revision không thể vượt nhau; giao dịch quan trọng `await` ghi xong mới trả kết quả.
4. **Test bằng giao thức thật.** Phần lớn test mở server trên cổng ngẫu nhiên rồi bắt tay, đăng nhập và gửi gói tin binary như client.

---

## Bắt đầu

**Yêu cầu:** Node.js ≥ 22, npm ≥ 10.

```bash
npm install --omit=dev    # chỉ cần chạy server: nhẹ, không tải trình duyệt
npm start
```

Mở <http://127.0.0.1:3100/choi/>. Tài khoản local **chỉ cần tên**, không dùng mật khẩu tài khoản thật.

> Chỉ `playwright` (dùng cho script `capture:*`) nằm ở `devDependencies`. Nếu cần chạy script chụp dữ liệu gốc thì cài đầy đủ bằng `npm install` — lệnh này sẽ tải thêm trình duyệt điều khiển (~300 MB).

### Về thư mục `client/`

`client/` (152 MB, ~5.900 file) **đi kèm repo**, nên clone xong là chạy được ngay — không cần tải thêm gì:

```text
client/
├── cdn-mct.tepaylink.vn/h5/    # script, âm thanh, hình ảnh, skin
└── h5.mongchiton.vn/           # trang đăng nhập + /choi/
```

Vì là tài nguyên nhị phân, lần clone đầu sẽ lâu hơn bình thường (khoảng 150 MB). Nếu chỉ muốn phần code:

```bash
git clone --depth 1 --filter=blob:none --sparse https://github.com/vo6tu7/vlcm.git
cd vlcm && git sparse-checkout set server resolved-data scripts
```

### Chạy instance riêng

```bash
PORT=32180 STATE_FILE=/tmp/mct-staging.json node server/index.cjs
```

### Kiểm tra nhanh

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

## Cấu hình

Không có dotenv — export biến môi trường trước khi chạy.

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `PORT` | `3100` | Cổng HTTP/WebSocket |
| `HOST` | `127.0.0.1` | Địa chỉ bind (đổi thành `0.0.0.0` nếu muốn truy cập từ máy khác) |
| `STATE_FILE` | `server/storage/state.json` | File trạng thái khi chạy JSON |
| `SESSION_TTL_MS` | `3600000` | Thời hạn token đăng nhập |
| `MAX_CONNECTIONS` | `500` | Số kết nối đồng thời |
| `PACKET_RATE` / `PACKET_BURST` | `200` / `400` | Giới hạn gói tin mỗi giây |
| `MAX_BUFFERED_BYTES` | `1048576` | Ngưỡng chống slow-consumer |
| `SAVE_INTERVAL_MS` | `1000` | Chu kỳ checkpoint |
| `MYSQL_URL` | — | Bật MySQL làm nguồn dữ liệu chính |
| `REDIS_URL` | — | Lưu session bằng Redis |
| `ADMIN_SHUTDOWN_TOKEN` | — | Bí mật riêng cho `POST /api/admin/shutdown` (không đặt = tắt) |
| `TRAINING_DUMMY` | — | `1` để bật Mộc Nhân luyện công |

Khi có `MYSQL_URL`, chạy migration và import trước:

```bash
npm run db:migrate
npm run db:import
```

---

## Kiểm thử

```bash
npm test                        # toàn bộ: 771 test / 98 file
node --test server/tests/ground-network.test.cjs   # một file
```

Trạng thái hiện tại (cài đầy đủ):

```text
# tests 771
# pass 771
# fail 0
```

Nếu chỉ cài gọn bằng `npm install --omit=dev`, 770 test vẫn chạy và **1 test UI tự bỏ qua** (test render mail bằng trình duyệt thật cần `playwright`). Cài đầy đủ `npm install` để chạy cả 771.

Test được chia theo tầng:

| Tầng | Ví dụ |
|---|---|
| Đơn vị | `collision`, `timing`, `effects`, `progression` |
| Giao thức | `protocol`, `mail-wire`, `trade-network`, `instance-network` |
| Tích hợp app thật | `death-network`, `logout-security`, `admin-shutdown` |
| Bảo mật | `achievement-claim-security`, `death-default-deny`, `voice-network-security` |

---

## Lỗi đã sửa

### Giai đoạn 2026-12-03 — phục hồi `app.cjs`

`server/src/app.cjs` từng bị ghi đè bằng một bản cũ hơn (636 dòng thay vì 703), làm mất khoảng sáu giai đoạn vá. 20 test đỏ, tất cả đều quy về đúng file này.

| Triệu chứng | Nguyên nhân | Cách xử lý |
|---|---|---|
| Đi xuyên tường, Stop teleport tới toạ độ bất kỳ | `app.cjs` không còn gọi `movement/ground.cjs`, ghi thẳng toạ độ cuối | Khôi phục xác thực từng ô + tiến theo thời gian |
| `POST /api/admin/shutdown` tắt server không cần xác thực | Mất khối kiểm tra `ADMIN_SHUTDOWN_TOKEN` | Trả 404 khi chưa cấu hình, 403 khi sai, so sánh `timingSafeEqual` |
| Token cũ vẫn dùng được sau khi logout | Mất route `logout/forget`, session không bị thu hồi | Thu hồi đúng token, đóng socket cùng token (1008), ưu tiên header `Bearer` |
| Login chen giữa lúc logout vẫn thành công | Đọc session một lần rồi tin luôn | Đọc lại session sau `await`, huỷ nếu đã bị thu hồi |
| Hộp thoại hồi sinh tự đóng khi login lúc đang chết | Thiếu S111 trước S680 | Gọi `death()` khi vào scene để xác hiện trước hộp thoại |
| Giao dịch C870 không sang tay vật phẩm | Thiếu `persist` nên cam kết không được ghi bền | Truyền `persist` (save + flush) vào trade |
| Vào phó bản bỏ qua kiểm tra cấp/lượt | Cổng map chuyển scene trực tiếp | Chặn ở `10051`, bắt buộc qua C651 |
| Mỗi lần chạy test đẻ thêm file rác | Test ghi `STATE_FILE` vào `server/storage`, checkpoint ghi lại sau khi unlink | Chuyển sang `os.tmpdir()` |

### Các giai đoạn trước

| Nhóm | Nội dung |
|---|---|
| Nhiệm vụ | 69 nhiệm vụ/70 mục tiêu giết thiếu điểm spawn → sinh quái theo mục tiêu; 3 vật phẩm nhiệm vụ không có nguồn → bổ sung shop/drop |
| Vật phẩm | Kích hoạt mô tả cho toàn bộ 4.492 vật phẩm; hiệu ứng dược phẩm hồi sinh lực/nội lực/thể lực/chân khí/EXP |
| Chiến đấu | Thêm rule riêng cho kỹ năng hỗ trợ, trị liệu quần thể, đẩy lùi, điểm huyệt, rút độc |
| Xã hội | Hoàn thiện hôn nhân + 4 kỹ năng đôi lứa, trade P2P, mail, voice chat |
| Giao diện | Tooltip vật phẩm, thanh công cụ, banner sự kiện, hộp thoại thành tựu, hiệu ứng đả toạ `eid10117` |

---

## Giao thức

Kết nối WebSocket tại `/ws`, khung nhị phân `[u16 length][i32 packetId][body]`. Gói đầu tiên là hello (id `1`) chứa token và role id.

| Gói | Chiều | Ý nghĩa |
|---|---|---|
| `1` / `101` / `102` | vào / ra | Đăng nhập, xác nhận, vào scene |
| `2` / `103` / `104` | vào / ra | Sẵn sàng, entity vào/ra vùng nhìn |
| `3` / `10061` / `10051` | vào | Stop, Walk, cổng chuyển scene |
| `105` / `106` / `107` | ra | Đồng bộ bước đi, dừng, hiệu chỉnh vị trí |
| `108` / `112` | ra | Chat, thông báo nổi |
| `109` / `110` / `111` / `115` | ra | Sát thương, thanh máu, tử vong, hồi sinh |
| `210` / `211` / `1212` | ra | Danh mục kỹ năng, trạng thái học, bảng nâng cấp |
| `680` / `657` | ra / vào | Hộp thoại hồi sinh và lựa chọn hồi sinh |

Nguyên tắc di chuyển: `10061` khai báo **đường đi dự kiến**, server duyệt từng ô và tiến dần theo thời gian; `3` chỉ được dừng trên đường đã xác thực. Sai lệch → server gửi `107` kéo client về vị trí đúng.

---

## Hạn chế đã biết

| Hạng mục | Trạng thái |
|---|---|
| Thú đặc biệt (packet `1346`) | Chưa có dữ liệu, trả thông báo |
| Bảng xếp hạng `504` / `506` | Chỉ có Đẳng cấp và Tài phú |
| Phó bản `653` / `656` / `658` | Chưa giải mã payload thưởng/thoát |
| Hôn nhân `882/884/891/893/897` | Chưa có shop cặp đôi, thì thầm, phi hành đôi |
| Nhiệm vụ ngày/tuần `3001` / `3002` | Danh mục rỗng, NPC chỉ hiện dấu |
| EXP / đồng / drop | Công thức local, chưa phải bảng thưởng gốc |

---

## Vận hành

```bash
sudo systemctl enable --now mongchiton
sudo systemctl status mongchiton
journalctl -u mongchiton -f
```

Service dùng cổng 3100; Nginx (nếu có) chuyển HTTP và WebSocket về `127.0.0.1:3100`.

**Sao lưu:** `server/storage/backups/` giữ các bản trước mỗi thay đổi lớn; có thể chụp thủ công bằng `node server/scripts/backup-state.cjs`.

**Tắt server:** `SIGTERM`/`SIGINT` lưu trạng thái rồi đóng bình thường. `POST /api/admin/shutdown` chỉ hoạt động khi đã đặt `ADMIN_SHUTDOWN_TOKEN`.

---

## Miễn trừ

Dự án phục vụ mục đích học tập, nghiên cứu giao thức mạng và lập trình server game. Toàn bộ tài nguyên hình ảnh, âm thanh, nội dung game thuộc bản quyền của chủ sở hữu gốc và **không** được phân phối kèm repository này. Không sử dụng cho mục đích thương mại.
