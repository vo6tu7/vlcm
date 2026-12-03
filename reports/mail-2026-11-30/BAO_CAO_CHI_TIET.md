**Báo cáo hoàn thiện hệ thống thư — 30/11/2026, múi giờ Việt Nam**

Đã tiếp tục phần việc dang dở của Phase 1b: giữ các bản sửa logic ở Bước 1, nối đủ 10 request mail ở Bước 2 và bổ sung kiểm tra WebSocket ở Bước 3. Phần triển khai và kiểm tra chức năng mail đã hoàn thành trong workspace. Bộ test toàn dự án hiện **516 PASS, 1 FAIL trên 517 test**, exit code **1**; chưa thể gọi toàn bộ suite là xanh. Một test cũ chốt cứng whitelist chưa có 2400/2401 nên không còn khớp policy mới đã được yêu cầu.

Không deploy, không restart tiến trình game đang chạy. Test WebSocket dùng server riêng trên cổng tạm và nhân vật trong bộ nhớ. SHA-256 của state thật trước/sau giống nhau; không sửa trade, package hoặc test cũ.

**1. Phạm vi công việc và bằng chứng bàn giao**

Yêu cầu được khôi phục từ cuộc chat trước và file đính kèm `213cfa23-ee16-46bb-99ef-7e0b1e940c23/Pasted text.txt`: system mail phải validate, claim atomic, delete phải confirm khi còn quà; wire request 2400–2409 theo layout client; Detail có tail 8 byte; chỉ cho phép List/Read lúc chết; không sửa trade hoặc test cũ; giữ nguyên state thật.

Ở lượt trước, Bước 1 đã được sửa và đạt 486 PASS. Lượt này hoàn thiện phần wire và test; yêu cầu mới “làm tiếp đi xong viết báo cáo chi tiết” được áp dụng cho toàn bộ phần còn lại.

| File | Công việc |
|---|---|
| [mail.cjs](C:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/mail.cjs) | Thêm `handle`, serializer response, claim một ô và batch atomic; đồng bộ Read/flags; giới hạn wire; push New/Summary. |
| [alive.cjs](C:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/src/gameplay/alive.cjs:17) | Thêm 2400 và 2401 vào nhóm packet được phép khi chết. |
| [mail-wire.test.cjs](C:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/tests/mail-wire.test.cjs) | File mới, 31 test qua socket thật, dispatcher gameplay và parser client. |
| [mail-step1.test.cjs](C:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/tests/mail-step1.test.cjs) | 24 test đã có từ lượt trước; giữ nguyên. |

Workspace không có metadata Git. Việc kiểm tra phạm vi dựa trên bản sao trước sửa và SHA-256 của 140 file source/test/config/package/state được ghi nhận. Manifest có cả bản test wire sơ khai do agent vừa tạo; file này được phân loại là file mới của lượt hiện tại, không phải test cũ.

Diff production của lượt hiện tại: [production.diff](C:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/reports/mail-2026-11-30/production.diff). Bản đối chiếu trước sửa nằm trong cùng thư mục: `mail-before.cjs`, `alive-before.cjs`. Diff này bắt đầu từ trạng thái **đã có Bước 1**, không phải từ source ban đầu của toàn dự án.

**2. Bước 1 — các bản sửa đã có được giữ và kiểm tra lại**

`sendMail` vẫn là API phát thưởng hệ thống. Không thêm senderRole và không trừ inventory của người chơi nào. Hàm kiểm tra recipient tồn tại, text hợp lệ, items là array, item ID tồn tại trong catalog, count nguyên dương, copper/gold nguyên không âm. Giá trị mỗi attachment/tiền gửi được giới hạn tối đa `2^31−1`; số dư sau nhận phải nằm trong `Number.MAX_SAFE_INTEGER`. Dữ liệu sai bị reject trước khi tạo thư hoặc save.

Xóa thư còn quà chưa nhận đủ cần `confirm=1`. Thư rỗng hoặc đã nhận đủ có thể xóa không cần confirm. Các trạng thái legacy `claimed=true`, timestamp, Claimed flag và got bits vẫn được nhận diện.

Nhận quà dùng `inventory.transaction`. Grant toàn bộ item trên bản clone trước khi cập nhật tiền và marker. Nếu grant hoặc save ném lỗi, khôi phục inventory, wallet, copper và trường claim của thư. Không có `await` ở giữa đoạn thay đổi này. Sau thành công mới gửi snapshot inventory và thông báo.

Bằng chứng Bước 1 đã có: lần chạy trước fix **16 test: 12 FAIL, 4 PASS**; sau sửa **24 test mới PASS**, cộng 4 test community thành **28 PASS**; toàn bộ dự án lúc đó **486 PASS, 0 FAIL**. Lượt hiện tại đã chạy lại 28 test này và tất cả vẫn PASS.

| Bằng chứng | File log |
|---|---|
| RED trước fix Bước 1, sao chép từ thư mục tạm của lượt trước | [step1-red.log](C:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/reports/mail-2026-11-30/step1-red.log) |
| PASS tập trung Bước 1 của lượt trước | [step1-targeted.log](C:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/reports/mail-2026-11-30/step1-targeted.log) |
| Full suite 486 PASS của lượt trước | [step1-full.log](C:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/reports/mail-2026-11-30/step1-full.log) |

**3. Bước 2 — đã nối đủ 10 request**

Dispatcher hiện có đã gọi `mail.handle?.(ws,id,b)` nên không cần sửa dispatcher. Module mail nay export `handle`; payload nhận vào là Buffer đã bỏ header 6 byte. Tất cả số nhiều byte dùng big-endian. Payload được kiểm tra đủ chiều dài trước khi thay đổi state; batch ID được loại trùng trước xử lý.

| Request | Payload | Hành vi đã triển khai | Response chính |
|---|---|---|---|
| 2400 List | page:u16, rows:u8 | Trang bắt đầu từ 1; trả dữ liệu hộp thư và counter. | 2420 Summary + 2421 Page |
| 2401 Read | mailId:i32 | Set Read và save đồng bộ. Không tồn tại thì chỉ trả Gone. | 2422 Detail + 2424 Result, op=5 |
| 2402 Claim | mailId:i32 | Nhận mọi quà còn lại của một thư, chống nhận lặp. | Result, op=1 |
| 2403 ClaimAll | Rỗng | Nhận các thư có quà chưa nhận đủ bằng một transaction. | Result, op=2, done=N |
| 2404 Delete | mailId:i32, confirm:u8 | Kiểm tra confirm trước khi xóa. | Result, op=3 |
| 2405 DeleteRead | Rỗng | Xóa batch thư đã đọc; từ chối cả batch nếu còn quà chưa được confirm. | Result, op=4, done=N |
| 2406 ClaimItem | mailId:i32, index:u8 | Nhận một attachment; set bit gotLines tương ứng; nhận lại trả Gone. | Result, op=6 |
| 2407 ReadAll | Rỗng | Đánh dấu toàn bộ thư chưa đọc và save trong cùng đoạn đồng bộ. | Result, op=7, done=N |
| 2408 ClaimMany | N:u8, N×mailId:i32 | Nhận batch ID đã chọn trong một transaction. | Result, op=8, done=N |
| 2409 DeleteMany | confirm:u8, N:u8, N×mailId:i32 | Preflight cả batch trước xóa; chống mất quà khi thiếu confirm. | Result, op=9, done=N |

Các mã Result khớp enum client: OK=0, Gone=1, NoGift=2, BagFull=3, MoneyFull=4, NeedConfirm=5, Busy=6, Nothing=7. Malformed payload hoặc confirm ngoài 0/1 trả Nothing, không thay đổi hộp thư. Batch quá 100 bị từ chối; ClaimMany chứa ID không tồn tại hoặc đã claim bị từ chối toàn bộ. Batch không có phần tử trả Nothing. Claim thư không có quà trả NoGift.

`ClaimAll` và `ClaimMany` không loop gọi `claim()` riêng lẻ, vì cách đó không rollback được cả batch và có thể tạo transaction lồng nhau. Thay vào đó, chúng lập toàn bộ kế hoạch nhận, cộng tổng copper/gold để kiểm overflow, grant mọi item trong một transaction rồi cập nhật tất cả marker. Một thư thất bại do túi hoặc tiền thì cả batch giữ nguyên, `done=0`. Mọi callback save thành công đều quan sát state batch đã đầy đủ.

`ClaimItem` chỉ nhận item của ô đã chọn, không tự nhận copper/gold. Khi nhận hết item thì set got.Items; chỉ khi đủ mọi loại quà của thư mới set Claimed và timestamp. Claim toàn thư sau một số ô đã nhận chỉ cấp phần còn lại.

Khi phát thư cho người đang online, server gửi thêm 2423 New và 2420 Summary bên cạnh thông báo 112 sẵn có. Gửi thư cho role offline vẫn ghi vào mailbox để List lấy ra sau đó.

**4. Byte layout và các quy ước đã áp dụng**

Frame: `totalLength:u16 | packetId:i32 | payload`, totalLength tính cả 6 byte header. Chuỗi dùng UTF-8 với prefix chiều dài u16.

| Response | Layout payload |
|---|---|
| 2420 Summary | total:u16, unread:u16, gifts:u16, flags:u8, rows:u8, boxMax:u16 |
| 2421 Page | page:u16, pages:u16, total:u16, unread:u16, gifts:u16, N:u8, N×MailRow |
| MailRow | id:i32, flags:u8, from:str, title:str, at:u32, exp:u32, item:i32 |
| 2423 New | id:i32, flags:u8, from:str, title:str |
| 2424 Result | op:u8, code:u8, id:i32, done:u16, left:u16, total:u16, unread:u16, gifts:u16, row:u8 |

Detail giữ đúng thứ tự bắt buộc: id:i32, flags:u8, from/title/body:str, at/exp:u32, copper:f64, gold:i32, locked:i32, expGift:f64, got:u8, itemCount:u8, rồi mỗi attachment gồm itemId:i32, count:i32, bind:u8. Sau đó **luôn gửi đủ tail 8 byte**:

```text
zhenqi:i32 = 0 | instanceCount:u8 = 0 | hoursCount:u8 = 0 | gotLines:u16
```

Với gotLines=5, test xác nhận tail bắt đầu đúng sau `39 + tổng(2 + UTF8-length từng chuỗi) + 9×itemCount` và có hex:

```text
00 00 00 00 | 00 | 00 | 00 05
```

Test cũng đưa payload vào chính hàm parser `pt` của client; parser đọc hết payload và nhận được gotLines=5.

`at = floor(mail.time/1000)`; `exp = at + 2592000`. Client hiển thị exp=0 là “Đã hết hạn”, nên dùng TTL 30 ngày theo quyết định Bước 0.5. Đây là quy ước local, không phải thời hạn server gốc đã được bắt packet để xác nhận.

Các assumption có comment trong code: `Result.left` là số thư còn trong hộp; `Result.row` là flags của thư vừa thay đổi cho thao tác đơn, bằng 0 cho batch. `DeleteRead` không có confirm trong payload, nên nếu tập thư đã đọc chứa quà chưa nhận đủ, toàn bộ thao tác trả NeedConfirm và không xóa thư nào.

Giới hạn mới để giữ wire hợp lệ: tối đa 16 attachment/thư vì gotLines là u16; dữ liệu legacy vượt 16 bị từ chối Read/Claim với Busy, giữ nguyên state. Page rows tối đa 100 và page count tối đa 65535. Test rows=255 với sender/title Unicode dài xác nhận frame vẫn nằm trong giới hạn u16. Counter u16 được chặn ở 65535; đây không phải thiết kế cho mailbox vô hạn.

Phase 1b chưa hỗ trợ metadata instance. Item được phát theo mặc định bound của inventory; Detail gửi bind=1 để phần xem trước khớp item sau nhận. Kiểm tra chéo đã phát hiện và sửa sai lệch bind=0 ban đầu trước lần chạy cuối.

Nguồn protocol là bundle có sẵn: `chunk-D4TFO44D.js`, parser Summary tại byte 1777, Page 6851, Detail 7240, New 8270, Result 8379; offset UTF-8, từ 0. Controller request nằm trong `main.js`, khoảng byte 1726424–1727929. Không thay đổi bundle client.

**5. Death whitelist**

Thêm 2400/2401 vào READ_ONLY_PACKETS; DEAD_ALLOWED_PACKETS lấy từ tập này. Cho phép nhân vật chết List và Read, nhưng 2402–2409 vẫn bị default-deny chặn. Response server→client 2420–2424 không được đưa vào whitelist.

Test socket cho nhân vật HP=0: List nhận Page; Read nhận Detail + Result; từng request 2402–2409 đều bị từ chối, không thay đổi inventory/wallet/mailbox và ghi đúng một warn mỗi request, dạng `[death-state] rejected packet=2402 role=810001`.

**6. Bước 3 — kết quả kiểm tra thực tế**

RED thật trước khi implement `handle`: **1 FAIL**, assertion cho thấy `mail.handle` là undefined. Log được giữ nguyên tại [step2-red.log](C:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/reports/mail-2026-11-30/step2-red.log). Sau đó bộ test được mở rộng trong cùng lượt thực hiện Bước 2/3; không có một mốc full RED riêng cho toàn bộ 31 test trước mọi chỉnh sửa. Báo cáo không coi các test được bổ sung sau đó là bằng chứng RED trước implementation.

Test wire dùng `WebSocketServer` thật trên `127.0.0.1` với port=0, client `ws` thật, codec frame và `gameplay.handle` production. Role/save ở bộ nhớ; không chạy app production, không lấy dữ liệu nhân vật thật. Các decoder `at`, `mt`, `pt`, `ut` được trích nguyên từ bundle bằng Acorn và chạy trong VM với reader kiểm tra byte. Đây là kiểm tra parser, không phải chạy toàn bộ giao diện trình duyệt.

31 test wire cuối cùng đạt **31 PASS, 0 FAIL**, exit code 0. Ma trận bao phủ:

- Đủ 10 request, đúng op/code, header, counter và phân trang từ 1.
- Read thành công trả đúng thứ tự Detail → Result; thư thiếu chỉ trả Gone Result.
- Summary, Page, Detail và Result được feed vào parser client.
- Luồng broadcast → List → Read → ClaimItem → nhận trùng → ô cuối → Claim trùng.
- gotLines=5 đúng offset và hex; bit 15 chạy được từ 0x8000 đến 0xffff.
- Batch thiếu chỗ ở item cuối rollback cả batch; tổng tiền overflow cũng không thay đổi gì.
- Save thứ nhất hoặc thứ hai ném lỗi: rollback inventory, tiền, mọi marker; giữ reference inventory/wallet cũ.
- Save thành công quan sát đủ toàn bộ batch, không thấy trạng thái dở dang.
- ID trùng không cấp thưởng hai lần; ID thiếu/đã claim làm cả batch bị từ chối.
- Hai frame Claim được gửi liền trong cùng WebSocket message: chỉ một OK, một Gone; inventory và tiền chỉ tăng một lần.
- Batch trên 100, payload thiếu/sai chiều dài, confirm sai, thư rỗng, attachment index sai.
- Death whitelist; 16/17 attachment; giới hạn page/frame với Unicode.

Log đầy đủ: [mail-wire-green.log](C:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/reports/mail-2026-11-30/mail-wire-green.log).

Lần chạy cuối `npm test`:

```text
tests       517
suites        2
pass        516
fail          1
cancelled     0
skipped       0
todo          0
duration_ms 11457.6499
exit_code     1
```

Test fail duy nhất: `alive policy has explicit reviewed whitelist and blacklist without overlapping IDs`, tại [alive-policy.test.cjs:46](C:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/server/tests/alive-policy.test.cjs:46). Expected array cũ không có 2400/2401, còn production có hai ID đúng yêu cầu mới. Không có test chức năng mail nào fail. Theo quy tắc của yêu cầu gốc: **“Không sửa test cũ để pass. Nếu test cũ fail do policy đổi → báo tôi.”**, test này được giữ nguyên. Vì vậy full suite vẫn trả exit code 1; để có full suite xanh về sau cần đồng bộ contract test với policy mới khi được cho phép sửa test đó.

Log toàn bộ, gồm diff assertion: [npm-test-final.log](C:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/reports/mail-2026-11-30/npm-test-final.log).

**7. State và phạm vi thay đổi**

```text
SHA256 trước = b323e93058adc4c87d6687f24d6f92be512a16a3629a62fd6a131add2d7383cd
SHA256 sau   = b323e93058adc4c87d6687f24d6f92be512a16a3629a62fd6a131add2d7383cd
```

Manifest xác nhận chỉ hai file production thay đổi trong lượt này: `server/src/gameplay/mail.cjs` và `server/src/gameplay/alive.cjs`. File test mới là `server/tests/mail-wire.test.cjs`. Toàn bộ test cũ, trade, package.json và package-lock.json giữ nguyên hash. Báo cáo/evidence được thêm dưới `reports/mail-2026-11-30/`.

Bằng chứng máy đọc được: [scope-audit-final.json](C:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/reports/mail-2026-11-30/scope-audit-final.json), baseline tại [baseline-hashes.json](C:/Users/Administrator/Downloads/Compressed/mongchiton-runtime/reports/mail-2026-11-30/baseline-hashes.json).

**8. Các điểm còn tồn tại và giới hạn đã xác định**

1. **UI cache của ClaimItem:** controller trong main.js tại byte khoảng 1723497 chỉ cập nhật flags khi nhận Result, không cập nhật cache detail.gotLines và không tự Read lại. Server vẫn chỉ trả Result cho 2406 theo bảng spec. Inventory và marker server đúng, nhưng một số ô quà trên UI có thể tiếp tục hiển thị trạng thái cũ cho tới khi client nhận Detail mới; đóng/mở đơn thuần có thể vẫn dùng cache. Chưa sửa client hoặc thêm Detail ngoài response table đã chốt.
2. **Hiển thị số dư:** helper claim cũ chỉ gửi snapshot inventory và thông báo, chưa có cơ chế cập nhật ngay cả wallet/copper UI trong đường mail. State tiền đã được test đúng; không khẳng định màn hình số dư đổi ngay. Không sửa packet ngoài phạm vi đã chốt.
3. **Metadata vật phẩm:** chưa hỗ trợ instance, giờ sử dụng, metadata couple hoặc preservation thuộc tính trang bị tùy biến. UI gốc hiện có 8 ô nhìn thấy, dù bitset protocol biểu diễn được 16; không khẳng định UI hiện hiển thị đủ 16 ô.
4. **ID thư có thể tái sử dụng:** công thức cũ `max(mailbox.id)+1` có thể tái sử dụng ID sau khi xóa thư ID cao nhất. Đây là hành vi có sẵn, được ghi nhận để tránh hiểu nhầm tính duy nhất dài hạn; chưa mở rộng sang migration hoặc bộ đếm ID bền vững.
5. **TTL:** đã gửi exp sau 30 ngày để client hiển thị đúng. Chưa thêm job xóa thư hết hạn hoặc một policy chặn claim theo thời gian; yêu cầu hiện tại chốt timestamp wire, không mô tả các nghiệp vụ đó.
6. **Atomicity:** được đảm bảo trong một tiến trình và một call stack đồng bộ; persistence thật dùng checkpoint deferred. Test rollback áp dụng cho lỗi đồng bộ. Chưa kiểm chứng crash durability, transaction MySQL, hoặc claim từ nhiều worker dùng chung database.
7. **Phạm vi xác minh:** đã test socket và parser client, chưa thao tác thủ công UI game và chưa deploy. Tiến trình game đang chạy chưa được restart để nạp source mới.
