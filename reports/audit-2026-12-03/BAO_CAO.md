# BÁO CÁO KIỂM TRA TOÀN BỘ SOURCE — 2026-12-03

Phạm vi: `server/` (56 file nguồn, ~8.834 dòng), `server/tests/` (98 file test), `client/`, `resolved-data/`, tài liệu gốc.
Thời điểm kiểm: 2026-12-03 16:25–16:40 (GMT+7).

---

## 1. KẾT LUẬN NHANH

| Hạng mục | Trước kiểm | Sau khi sửa |
|---|---|---|
| `npm test` | **751 pass / 20 fail** (771 test) | **771 pass / 0 fail** |
| Server khởi động, `/healthz`, `/choi/`, `/api/login` | OK | OK |
| File nguồn bị thoái hoá | `server/src/app.cjs` | Đã phục hồi |

**Nguyên nhân gốc của 20 lỗi: `server/src/app.cjs` đã bị ghi đè bằng một bản cũ hơn** (mtime 2026-12-03 16:18, ngay trước lúc kiểm tra). Bản cũ này mất khoảng 6 giai đoạn vá trước đó. Toàn bộ 20 test fail đều xuất phát từ đúng một file này — không phải lỗi rải rác trong logic game.

Sau khi phục hồi bản đúng + vá 2 chỗ còn thiếu, **toàn bộ 771 test xanh**, server chạy bình thường.

---

## 2. LỖI NGHIÊM TRỌNG NHẤT — `app.cjs` bị thoái hoá

### 2.1 Bằng chứng

- `server/src/app.cjs` hiện tại: **636 dòng, 25.099 byte**.
- Bản đầy đủ gần nhất còn lưu trong repo: `reports/security-phase6-2026-12-01/before/app.cjs` — **703 dòng, 28.594 byte**.
- `diff` cho thấy bản đang chạy **thiếu** các khối: kiểm tra token admin, CORS, route `logout/forget/resolve`, `GET /wallet`, module `movement/ground.cjs`, `persist` cho giao dịch, `instance.snapshot`, `marriage.login`.
- Hệ quả phụ: `server/src/movement/ground.cjs` (172 dòng) **chỉ còn được test import**, không còn đường nào trong production dùng tới → di chuyển không còn được xác thực địa hình.

### 2.2 Những gì đã bị mất (đối chiếu test)

| Chức năng bị mất | Test phát hiện | Hành vi sai thực tế |
|---|---|---|
| Xác thực di chuyển theo địa hình (`ground.cjs`) | `ground-network` (3 test) | Stop/Walk nhận toạ độ tuỳ ý → **teleport**; đi xuyên tường; cam kết toạ độ cuối ngay lập tức thay vì đi dần theo thời gian |
| Token admin cho HTTP shutdown | `admin-shutdown` (2 test) | `POST /api/admin/shutdown` **không cần xác thực**, trả 200 và tắt server |
| Thu hồi session khi logout/forget | `logout-security` (6 subtest) | Route không tồn tại; token cũ vẫn dùng được sau khi logout |
| Cổng vào phó bản phải qua C651 | `instance-network` (4 test) | Đi thẳng vào map phó bản, bỏ qua kiểm tra cấp/lượt; C2041 dịch chuyển thoát khỏi phó bản đang chạy |
| `persist` cho giao dịch C870 | `trade-network` (2 test) | Giao dịch không ghi bền → vật phẩm không sang tay (0 thay vì 100) |
| `marriage.login` khi vào scene | `marriage-network` (1 test) | Client không nhận trạng thái hôn nhân sau khi login |
| Khôi phục xác + hộp thoại hồi sinh | `death-network` (1 test) | Login khi đang chết: không có S111 trước S680 nên client đóng hộp thoại hồi sinh ngay |

### 2.3 Đã khắc phục

1. Phục hồi `server/src/app.cjs` từ bản đầy đủ 703 dòng trong `reports/security-phase6-2026-12-01/before/app.cjs`.
2. Viết lại phần **logout/forget** (bản snapshot chỉ trả `{ok:true}`, chưa thu hồi token):
   - Ưu tiên `Authorization: Bearer` trước `body.token` (token cũ trong body không thu hồi được session khác).
   - `sessions.delete(token)` đúng token, đóng socket cùng token với mã 1008, trả 401 nếu token không hợp lệ.
3. Chống race login/logout: sau `await sessions.get/expiresAt`, đọc lại session lần nữa trước khi gửi S101 — logout chen giữa hai bước sẽ thắng.
4. Khôi phục xác khi vào scene: nếu `!isAlive(role)` gọi `gameplay.death(ws)` trước `instance.snapshot(ws)` → S111 đến trước S680.

File lưu trữ để đối chiếu:
- Bản hỏng: `reports/audit-2026-12-03/app.cjs.broken-2026-12-03`
- Bản đã sửa: `reports/audit-2026-12-03/app.cjs.fixed-2026-12-03`

> Lưu ý: thư mục này **không phải git repo**. Đây chính là lý do một file có thể bị ghi đè âm thầm mà không có cách nào `git diff` hay `git checkout` để cứu. Nên `git init` + commit ngay.

---

## 3. TÌNH TRẠNG RUNTIME SAU KHI SỬA

Đã chạy thử trên cổng riêng (32111) với `STATE_FILE` tạm:

- `GET /healthz` → **200**, JSON đầy đủ (uptime, connections, memory, cpu, eventLoopP95Ms, storage, persistence).
- `GET /choi/` → **200** (client tải được).
- `POST /api/login` → **200**, trả `token`, `res`, `roles`, `channels`.
- Log khởi động: `Local client: http://localhost:32111/choi/` — không có exception.

Cổng **3100 hiện không có tiến trình nào lắng nghe** — server "daemon" mà tài liệu nhắc tới đang tắt, cần `npm start` lại nếu muốn chơi.

---

## 4. NHỮNG PHẦN CÒN THIẾU THEO THIẾT KẾ (không phải lỗi mới)

Đây là các stub/TODO có chủ ý, vẫn tồn đọng:

| Vị trí | Nội dung |
|---|---|
| `server/src/gameplay/mounts.cjs:121` | Packet **1346** (thú đặc biệt) → chỉ trả notice "chưa có đủ dữ liệu" |
| `server/src/gameplay/ranking.cjs:47` | Bảng xếp hạng **504/506** → notice "chưa có trên server local"; chỉ có 2 bảng: Đẳng cấp, Tài phú |
| `server/src/gameplay/instance-handler.cjs:226` | TODO: chưa giải mã payload **653/656/658** (Reward/Leave/MazeExp) |
| `server/src/gameplay/marriage.cjs:255` | TODO: **882/884** (shop cặp đôi), **891** (thì thầm), **893** (ngọc), **897** (phi hành đôi); tiệc cưới 1160–1179 ngoài phạm vi |
| `server/src/gameplay/tasks.cjs` | Nhiệm vụ ngày/tuần 3001/3002 rỗng (0 mục tiêu, 0 thưởng) — chỉ để NPC hiện dấu |
| Toàn cục | Bảng EXP/đồng/drop vẫn là công thức local, không phải bảng gốc |

---

## 5. VẤN ĐỀ VỆ SINH DỮ LIỆU / TÀI LIỆU

1. **61 file rác trong `server/storage/`**: `test_delete_state_*.json`. Nguồn: `server/tests/role-delete-and-welfare-items.test.cjs:151` ghi `STATE_FILE` vào `../storage/` thay vì `os.tmpdir()`. Mỗi lần chạy test lại sinh thêm 1 file. Nên sửa test dùng tmpdir.
2. **`server/storage/original-profile/` = 373 MB** — profile Edge dùng cho script capture. Chiếm 62% dung lượng dự án (tổng 602 MB). Có thể chứa cookie/token trình duyệt; nên chuyển ra ngoài hoặc nén.
3. **82 file ảnh ở thư mục gốc** (`all_effects_grid.png`, `candidate_grid*.png`, `inspect_*.png`, `meditate_cluster_*.png`…) — rác từ quá trình phân tích effect. Nên gom vào `reports/` hoặc xoá.
4. **`PROJECT_HANDOFF.md` bị trùng lặp**: các mục 28, 29, 30, 33, 34, 35, 38, 39 xuất hiện **2 lần** (10 lần trùng tiêu đề). File 178 KB.
5. **Số liệu trong tài liệu đã cũ**: mục 12 ghi "121 test, 120 pass, 1 fail" và mục 39 ghi "186/186" — thực tế hiện tại là **771 test**. README/server README cũng không còn khớp.
6. **`tmp-server.log`, `tmp-vcm-data/`** vẫn còn trong repo (đã được ghi chú là "giữ lại").

---

## 6. RỦI RO BẢO MẬT CÒN LẠI

| Mức | Vấn đề | Ghi chú |
|---|---|---|
| Cao (nếu mở ra Internet) | `POST /api/login` chỉ cần **tên tài khoản**, không mật khẩu → ai vào được cổng là đăng nhập được **mọi tài khoản**, kể cả nhân vật có sẵn | Đây là thiết kế "local" có chủ ý; chỉ an toàn khi bind 127.0.0.1 (mặc định đúng) |
| Trung bình | `/api/random-name` không cần session | Rò rỉ `db.next`, không đáng kể |
| Trung bình | Mọi request `/cdn/...` không tìm thấy file sẽ **fetch ra CDN ngoài rồi ghi xuống đĩa** | Có thể bị lợi dụng để làm đầy đĩa; path đã bị giới hạn trong thư mục CDN |
| Thấp | `writeEntity` gửi cứng HP `1000/1000` cho entity của người khác | Thanh máu chỉ đúng sau packet 110 đầu tiên |
| Thấp | `/api/role/create` không kiểm tra **trùng tên**, không validate `party`/`head` | Có thể tạo 2 nhân vật cùng tên |
| Đã vá | Admin shutdown không xác thực | Nay trả 404 khi chưa cấu hình token, 403 khi sai, so sánh bằng `timingSafeEqual` |

---

## 7. ĐỀ XUẤT ƯU TIÊN

1. **`git init` + commit baseline ngay** — sự cố hôm nay sẽ lặp lại nếu không có version control.
2. Sửa `role-delete-and-welfare-items.test.cjs` dùng `os.tmpdir()` và dọn 61 file rác.
3. Dọn `original-profile` (373 MB) và 82 ảnh ở root; cập nhật `.gitignore`.
4. Gộp/dọn `PROJECT_HANDOFF.md` (bỏ mục trùng), cập nhật lại số test thực tế.
5. Nếu định mở server ra ngoài localhost: bắt buộc thêm mật khẩu/token cho `/api/login` trước.
6. Các stub 1346, ranking 504/506, phó bản 653/656/658, hôn nhân 882/884/891/893/897 — làm theo nhu cầu người chơi thực tế.
