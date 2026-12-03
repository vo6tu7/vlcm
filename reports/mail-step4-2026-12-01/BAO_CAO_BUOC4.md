# Báo cáo Bước 4 — whitelist và mail edge cases

Ngày kiểm tra: 01/12/2026 (Asia/Saigon).

Bước 4 đã hoàn tất. Không sửa production code, client bundle hoặc trade. Chỉ sửa test whitelist cũ theo policy mới và thêm các test kiểm chứng; không deploy hoặc restart server.

## 1. Sửa test whitelist

Đã sửa [alive-policy.test.cjs](C:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/tests/alive-policy.test.cjs):

- Thêm 2400 và 2401 vào danh sách read-only kỳ vọng.
- Giữ 2402–2409 ngoài whitelist khi nhân vật chết.
- Thêm đúng comment lịch sử policy:

```js
// Policy changed 2026-11-30: mail List (2400) and Read (2401) added to DEAD_ALLOWED_PACKETS — read-only mail ops allowed during death. Old expectation (reject) was correct under previous policy.
```

Test trước sửa: **1 FAIL, 0 PASS**, do expectation cũ thiếu 2400/2401. Test sau sửa: **3 PASS, 0 FAIL** cho contract whitelist và hai ID mail.

Diff: [whitelist.diff](C:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/reports/mail-step4-2026-12-01/whitelist.diff).

## 2. Ba test death behavior mới

Trong [mail-step4.test.cjs](C:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/tests/mail-step4.test.cjs), dùng WebSocket thật, gameplay dispatcher thật và port tạm:

1. HP=0 + 2400 List → dispatch thành công, nhận 2420 Summary và 2421 Page.
2. HP=0 + 2401 Read → dispatch thành công, nhận 2422 Detail và 2424 Result op=5.
3. HP=0 + 2402 Claim → bị từ chối, không đổi state, ghi đúng `[death-state] rejected packet=2402 role=...`.

Bộ test riêng Bước 4: **7 PASS, 0 FAIL**. Log: [edge-green.log](C:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/reports/mail-step4-2026-12-01/edge-green.log).

## 3. Edge cases đã xác nhận

| Edge case | Kết quả | Bằng chứng |
|---|---|---|
| item ID không tồn tại | Reject trước mailbox init/save | `mail-step1.test.cjs:67` |
| count <= 0 | Reject trước side effect | `mail-step1.test.cjs:71` |
| copper âm | Reject trước side effect | `mail-step1.test.cjs:77` |
| copper/gold overflow | Reject; thêm biên chính xác 2,147,483,648 | `mail-step4.test.cjs` |
| 2 request Claim riêng trên 2 WebSocket | Một OK, một Gone; nhận đúng một lần | `mail-step4.test.cjs` |
| ClaimAll 3 thư, grant thư thứ hai thất bại | Rollback toàn bộ, done=0, BagFull | `mail-step4.test.cjs` |
| ClaimMany 101 ID khác nhau | Reject trước transaction, không đổi state | `mail-step4.test.cjs` |
| Detail gotLines=5 | Offset đúng, tail hex `0000000000000005` | `mail-wire.test.cjs:276` |

Các test mail trước đó vẫn chạy lại: **55 PASS, 0 FAIL** cho `mail-step1.test.cjs` và `mail-wire.test.cjs`.

## 4. Kiểm tra UI body và attachment

Đã thêm [mail-ui-render.test.cjs](C:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/tests/mail-ui-render.test.cjs) và chạy **2 PASS, 0 FAIL** bằng headless Edge.

Test dùng parser `pt` và phương thức `U.renderDetail` thật từ bundle client, không mock logic parser/render chính:

- Body UTF-8 có emoji và newline được hiển thị đúng nguyên văn từ Detail payload.
- `gotLines=5` được diễn giải đúng: attachment index 0 và 2 có `is-got`, không claimable; index 1 có `is-claimable`, chưa `is-got`.
- Tail Detail giữ `zhenqi=0`, `gotLines=5`.

Đây là kiểm tra parser-to-DOM và trạng thái class, chưa phải visual screenshot review toàn cửa sổ game; art, tooltip, scrollbar và responsive skin chưa được tải. Chi tiết: [ui-audit.md](C:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/reports/mail-step4-2026-12-01/ui-audit.md).

UI còn một giới hạn đã xác nhận: sau Result-only 2406 ClaimItem, controller `main.js` cập nhật row flags nhưng không patch/invalidate cache `details[id].gotLines`, không gọi Read lại. Vì vậy Detail đang mở có thể hiển thị ô cũ cho tới khi có Detail/Page refresh. Không sửa client trong Bước 4.

## 5. Full test suite

Lần chạy đầu sau khi thêm test có một lỗi Biguan không liên quan mail; test Biguan riêng PASS và full suite chạy lại đã xanh. Kết quả cuối cùng:

```text
tests       528
suites        2
pass        528
fail          0
cancelled     0
skipped       0
todo          0
exit_code     0
```

Log: [npm-test-final-rerun.log](C:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/reports/mail-step4-2026-12-01/npm-test-final-rerun.log).

Test Biguan riêng cũng đạt 2 PASS, 0 FAIL. Không có production failure trong lần chạy cuối.

## 6. Phạm vi và state

So với baseline được chụp trước Bước 4:

- Production thay đổi: **0 file**.
- Client bundle thay đổi: **0 file**.
- Test cũ thay đổi: chỉ `server/tests/alive-policy.test.cjs` theo đúng policy request.
- File test mới: `server/tests/mail-step4.test.cjs`, `server/tests/mail-ui-render.test.cjs`.
- Trade không đổi.
- `package.json` và `package-lock.json` không đổi.
- SHA-256 state trước/sau giống nhau:

```text
B323E93058ADC4C87D6687F24D6F92BE512A16A3629A62FD6A131ADD2D7383CD
```

Manifest: [scope-audit-final.json](C:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/reports/mail-step4-2026-12-01/scope-audit-final.json).

Bước 4 đã xong. Tôi dừng tại đây và chưa sang Phase 2.
