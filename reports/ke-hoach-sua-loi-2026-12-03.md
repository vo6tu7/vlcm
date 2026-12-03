# KẾ HOẠCH SỬA LỖI — 2026-12-03

Phạm vi: rà soát `server/src` (56 file, ~8.800 dòng) sau khi 771/771 test xanh.
Nguyên tắc: test hiện có phủ khá tốt phần **gameplay**, nên lỗi còn lại tập trung ở **vòng đời server, bảo mật kênh phụ, và các đường dẫn ít test chạm tới**.

## Trạng thái

| Giai đoạn | Nội dung | Trạng thái |
|---|---|---|
| 1 | P0: timer crash, quyền tải voice, auto-fetch CDN | ✅ xong (commit `8402edf`) |
| 2 | P1: HP entity, tạo nhân vật, giftcode, chat, session | ✅ xong |
| 3 | P2: cache file tĩnh, `titles.sync`, voice TTL | ✅ xong |
| 4 | P3: tính năng thiếu | chưa làm |

Test: 771 → **783** (thêm 12 test cho giai đoạn 1–3).

**Kết quả đo giai đoạn 3:** mỗi request `main.js` (1,8 MB) trước đây tốn ~11,7 ms CPU chỉ để đọc + `replaceAll`; nay lấy từ cache, tổng 7,25 ms/request (chủ yếu là truyền 1,8 MB qua loopback).

---

## 1. Danh sách lỗi tìm được

### P0 — Có thể làm sập server / lộ dữ liệu / mất state

| # | Lỗi | Vị trí | Hậu quả thực tế |
|---|---|---|---|
| 1 | Timer `titles.sync()` và `sendX2()` chạy ngoài `try/catch`, toàn bộ process **không có** handler `uncaughtException` | `app.cjs:387-395` | Một exception bất kỳ trong 2 timer này (dữ liệu nhân vật hỏng, vòng lặp vô hạn, JSON lỗi) → **process chết**, mọi người mất kết nối, state có thể chưa kịp ghi |
| 2 | Tải voice chỉ kiểm tra quyền với kênh **thì thầm** (có `recipientId`). Kênh thế giới / gần / tổ đội / bang: ai biết `voiceId` cũng tải được | `voice.cjs:244-258` | `voiceId` tăng tuần tự 1,2,3… → người ngoài **quét ID là nghe được thoại** của tổ đội/bang/khu vực. Rò rỉ riêng tư |
| 3 | Tự động tải file thiếu từ CDN gốc không giới hạn kích thước, không kiểm tra content-type, không giới hạn số lần | `app.cjs:194-224` | Request `/cdn/<path bất kỳ>` không có thật → server fetch về và **ghi vào đĩa**. Có thể bị lợi dụng làm đầy ổ đĩa → checkpoint ghi thất bại → mất dữ liệu |

### P1 — Người chơi nhìn thấy / khai thác được

| # | Lỗi | Vị trí | Hậu quả |
|---|---|---|---|
| 4 | `writeEntity` gửi cứng HP `1000/1000` cho entity của người khác | `app.cjs:426-427` | Vào cảnh thấy mọi người đầy máu 1000/1000 cho tới packet 110 đầu tiên; người chơi cấp cao nhìn như yếu |
| 5 | `/api/role/create` không kiểm tra tên (rỗng/khoảng trắng/**trùng**), `party`, `head` | `app.cjs:166-179` | Tạo được 2 nhân vật cùng tên; `party: 99` → **không có kỹ năng khởi đầu** (init tìm `party` hợp lệ 1–4); `head` lạ → sai avatar |
| 6 | Giftcode không giới hạn số lần thử | `welfare.cjs:453` | Mã ngắn dạng `TANTHU`, `VIP888` → brute force trong vài phút, nhận toàn bộ quà |
| 7 | Chat không kiểm tra `channel`, không giới hạn tần suất theo người | `app.cjs:612-626` | Gửi kênh lạ làm client hiển thị sai tab; spam 200 gói/giây (chỉ chặn ở mức packet budget toàn cục) |
| 8 | `Sessions.set` ném `Error('Session capacity')` khi đủ 10.000 session | `sessions.cjs:6` | Login trả **HTTP 500** thay vì 429/401; không có cơ chế dọn session cũ theo tài khoản |

### P2 — Hiệu năng (chưa đau, nhưng sẽ đau khi đông người)

| # | Vấn đề | Vị trí | Ghi chú |
|---|---|---|---|
| 9 | Mỗi request file tĩnh đều `readFileSync` + `replaceAll` chuỗi | `app.cjs:230-252` | `main.js` 1,8 MB bị đọc và thay chuỗi **mỗi lần** tải → chặn event loop, không có cache header |
| 10 | `titles.sync` mỗi 2 giây: `JSON.stringify` cho **từng client** × toàn bộ roles | `titles.cjs:265-283` | 100 người chơi × 100 nhân vật = 10.000 phép so sánh chuỗi mỗi 2 giây |
| 11 | Voice giữ tối đa 500 bản × 256 KB = **128 MB RAM**, không có TTL | `voice.cjs:15` | Bản ghi cũ chỉ bị đẩy khi vượt 500, không tự hết hạn |

### P3 — Tính năng thiếu (đã ghi trong README, không phải bug)

Thú đặc biệt `1346`, xếp hạng `504/506`, phó bản `653/656/658`, hôn nhân `882/884/891/893/897`, nhiệm vụ ngày/tuần `3001/3002`.

---

## 2. Bắt đầu từ đâu

**Bắt đầu ở P0, cụ thể là lỗi #1 (timer crash).**

Lý do:

1. **Bán kính ảnh hưởng lớn nhất.** Ba lỗi P0 khác chỉ ảnh hưởng một người hoặc một tính năng; timer crash đá **toàn bộ** người chơi ra và có thể làm mất state chưa kịp ghi. Với một server để share cho nhiều người, đây là lỗi tệ nhất có thể có.
2. **Sửa rẻ nhất.** Chỉ cần bọc `try/catch` cho 2 timer + thêm `process.on('uncaughtException')` / `unhandledRejection` để log rồi tiếp tục, không cần đổi kiến trúc. Ước lượng: 20 dòng.
3. **Kiểm chứng được ngay.** Viết test ném lỗi trong timer rồi khẳng định server vẫn phản hồi `/healthz` — test đỏ trước, xanh sau, không cần chơi thật.

Sau đó tới #2 (voice) vì cùng nhóm "im lặng, không ai biết cho tới khi bị lợi dụng", rồi #3 (đĩa) vì nó là đường dẫn tới mất dữ liệu.

---

## 3. Kế hoạch theo giai đoạn

### Giai đoạn 1 — Chống sập và bịt rò rỉ (P0) · ~1 buổi

| Việc | Cách làm | Test |
|---|---|---|
| 1.1 Bọc timer | Tách `safe(fn)` dùng chung; bọc `titles.sync`, `x2Timer`, `pingTimer`; thêm `process.on('uncaughtException')` + `unhandledRejection` chỉ log, không thoát | `crash-safety.test.cjs`: tiêm role hỏng → timer ném lỗi → `/healthz` vẫn 200, process còn sống |
| 1.2 Quyền tải voice | Lưu `audience: Set<roleId>` lúc broadcast; khi tải kiểm tra `audience.has(ws.role.id)`; dọn audience khi xoá bản ghi | `voice-download-auth.test.cjs`: người ngoài tổ đội/bang xin `voiceId` → không nhận 2343 |
| 1.3 Giới hạn auto-fetch | Chỉ fetch khi `rel` khớp danh sách đuôi cho phép; giới hạn `Content-Length` (vd 8 MB); đếm số lần fetch/phút; ghi log | `static-fetch-guard.test.cjs`: path lạ không tạo file; file quá lớn bị từ chối |

**Điều kiện xong:** 3 test mới xanh, `npm test` vẫn 771+ xanh, không đổi hành vi gameplay.

### Giai đoạn 2 — Sửa lỗi người chơi thấy (P1) · ~1 buổi

| Việc | Cách làm | Test |
|---|---|---|
| 2.1 HP entity | `writeEntity` lấy `currentHp/maxHp` từ stats thay vì 1000 | Test: vào cảnh thấy HP đúng của người khác |
| 2.2 Tạo nhân vật | Trim tên, chặn rỗng/trùng (không phân biệt hoa thường), `party ∈ 1..4`, `head ∈ 10..39` | `role-create-validation.test.cjs` |
| 2.3 Giftcode | Đếm số lần sai theo nhân vật (vd 5/phút, 20/ngày), chặn tạm 10 phút | `gift-code-rate-limit.test.cjs` |
| 2.4 Chat | Validate `channel ∈ 0..N`, giới hạn 5 tin/5 giây mỗi nhân vật | `chat-rate-limit.test.cjs` |
| 2.5 Session đầy | Trả 429 kèm thông báo thay vì 500; dọn session hết hạn trước khi tạo mới | `session-capacity.test.cjs` |

### Giai đoạn 3 — Hiệu năng (P2) · nửa buổi

| Việc | Cách làm |
|---|---|
| 3.1 Cache file tĩnh | Cache `Buffer` + `ETag` trong Map (giới hạn 64 MB), trả 304 khi khớp; chỉ `replaceAll` một lần lúc nạp |
| 3.2 `titles.sync` | Đánh dấu dirty theo role + scene, chỉ tính lại fingerprint khi có thay đổi |
| 3.3 Voice TTL | Thêm `expiresAt` (vd 10 phút), quét mỗi phút, giải phóng bộ nhớ |

### Giai đoạn 4 — Tính năng thiếu (P3) · theo nhu cầu

Chỉ làm khi có người chơi thật sự dùng tới. Ưu tiên đề xuất: `882/884` (shop cặp đôi) và `653/656/658` (thưởng/thoát phó bản) vì ảnh hưởng trải nghiệm cuối game.

---

## 4. Quy ước khi làm

1. **Test đỏ trước, sửa sau.** Mỗi lỗi một test tái hiện được, không sửa "cảm tính".
2. **Một commit một lỗi**, message ngắn, không gộp.
3. **Chạy full `npm test` sau mỗi giai đoạn**, không chỉ test mới.
4. **Không đổi giao thức** nếu không có lý do: client gốc là hợp đồng cố định, đổi packet là vỡ UI.
5. **Ghi lại vào `reports/`** mỗi giai đoạn, giống các phase trước.

---

## 5. Ước lượng

| Giai đoạn | Số lỗi | Công sức | Rủi ro |
|---|---|---|---|
| 1 — P0 | 3 | ~1 buổi | Thấp (chỉ thêm guard) |
| 2 — P1 | 5 | ~1 buổi | Trung bình (đổi hành vi tạo nhân vật, chat) |
| 3 — P2 | 3 | ~nửa buổi | Thấp (chỉ tối ưu) |
| 4 — P3 | 6 nhóm | nhiều buổi | Cao (phải giải mã thêm gói tin) |

**Đề xuất:** làm giai đoạn 1 ngay trong phiên này, giai đoạn 2 phiên sau, P2/P3 để sau khi có người chơi thật.
