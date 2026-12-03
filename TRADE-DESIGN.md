# TRADE-DESIGN — Phase 2

Trạng thái: thiết kế chờ review; chưa triển khai. Packet 870 (0x366), action 1–10; phản hồi dùng 871–877 theo layout client, lỗi kèm thông báo rõ ràng.

## 1. State machine
- `idle → inviting → negotiating → locked → accepted → committing → completed`; `accepted` nghĩa là một bên đã Confirm, bên còn lại chưa Confirm.
- Request/Answer tạo phiên với `tradeId` duy nhất; mỗi người chỉ được tham gia một lời mời/phiên, kiểm tra lại online, cùng scene và khoảng cách ≤ 6 ô khi nhận lời.
- Trong `negotiating`, mỗi bên có cờ Lock riêng; chỉ khi cả hai đã Lock cùng `offerRevision` mới vào `locked` và được Confirm.
- Thay đổi offer hợp lệ tăng revision, xóa cả hai Lock/Confirm; bên đã Lock muốn sửa phải Cancel rồi mở phiên mới; không có chuyển ngược sau `accepted`.
- Từ inviting/negotiating/locked/accepted có thể sang `cancelled` khi từ chối, Cancel, disconnect hoặc timeout; khi committing chỉ coordinator được quyết định kết quả.

## 2. Cơ chế Lock túi đồ hai bên
- Chọn khóa toàn bộ túi và tiền đồng của cả hai từ lúc vào `negotiating` đến completed/cancelled; Lock UI chỉ là xác nhận nội dung offer, khác khóa tài sản.
- Khóa theo `roleId`, chủ khóa là `tradeId`; giữ khóa hai bên theo thứ tự roleId tăng dần, có kiểm tra chủ khóa khi giải phóng.
- Guard chung phải bao phủ mọi writer: bán/dùng/chuyển/tách/xếp đồ, trang bị, mail, shop, nhiệm vụ, loot và job; thao tác người chơi bị từ chối, thưởng hệ thống được xếp hàng đến khi giải khóa.
- Bàn trade chỉ giữ reservation `{ownerId, slot, itemId, count, fingerprint}`; chưa trừ đồ/đồng. `itemId` là mã loại vật phẩm, không đủ để nhận diện một stack/instance.
- Kiểm tra slot duy nhất, số lượng nguyên dương, quyền sở hữu, trạng thái không khóa và fingerprint tại AddItem, Lock và commit; không tin dữ liệu item từ client.

## 3. Disconnect
- Thiết kế hook `trade.onDisconnect(ws)` ở đầu cleanup close trong `app.cjs`, trước bỏ ownership/save; hiện close chưa gọi `trade.cancel`.
- Trước committing: Cancel idempotent, xóa lời mời/reservation, giải khóa cả hai và báo người còn online; đồ vẫn trong túi chủ cũ nên tuyệt đối không grant hoàn trả.
- Trong committing hoặc chờ persistence: disconnect không được rollback riêng; coordinator giữ khóa và quyết định theo receipt đã lưu bền vững.
- Reconnect phải chờ phiên pending được phân giải rồi nhận snapshot inventory/đồng/kết quả; socket cũ không được điều khiển phiên mới.
- Mời hết hạn sau 60 giây; phiên hết hạn sau 120 giây không hoạt động hoặc tối đa 5 phút; timeout/shutdown dùng cùng cleanup, không tự hủy commit đang pending.

## 4. Chống Double-Accept
- Dùng mutex/gate chung theo tradeId và chuyển trạng thái nguyên tử `accepted → committing`; đặt trạng thái trước mọi await, chỉ một commit được quyền chạy.
- Mỗi người chỉ đặt `confirmedRevision` một lần; Confirm lặp trả kết quả cũ. Hàng đợi riêng từng WebSocket không bảo vệ được phiên hai người.
- Bắt buộc dùng `inventory.transaction()`; API hiện chỉ bảo vệ một role, nên chạy tuần tự trên hai bản nháp độc lập, callback đồng bộ, không nested; tính đồng trên nháp.
- Trong từng transaction, `tx.consume` đồ gửi trước rồi `tx.grant` đồ nhận; cần mở rộng grant để giữ nguyên `bind === false` vì grant hiện tại không giữ thuộc tính này. Lỗi/thiếu chỗ thì bỏ cả hai nháp, không mutate role thật.
- Sau khi cả hai nháp hợp lệ, publish hai inventory + hai số dư + receipt trong một đoạn không await; giữ khóa đến durable commit rồi mới ACK. Save trong bước draft phải được coordinator buffer, không tự persist từng bên.

## 5. Chống Dup / Replay packet
- Chọn idempotency key `(tradeId, offerRevision, roleId, Confirm)`; nonce tradeId do server sinh ngẫu nhiên tối thiểu 128 bit, không tái dùng khóa ghép hai roleId.
- Client phải echo tradeId/revision và lockToken riêng mỗi người, mỗi vòng Lock; server kiểm tra actor/socket hiện hành và token trước khi ghi cờ Confirm.
- Bổ sung metadata có version cho packet 870 và response 871–877 trong bước code; chưa có client echo thì phải từ chối mở trade an toàn, không coi nonce chỉ nằm ở server là chống replay đầy đủ.
- Token sai/cũ, revision cũ hoặc trạng thái terminal không được tạo lần swap mới; packet lặp trong committing chỉ trả pending, sau completed trả receipt và snapshot hiện tại.
- Receipt hoàn tất lưu cùng tài sản; hết thời hạn lưu receipt thì tradeId lạ/cũ luôn bị reject, không tạo lại phiên từ Confirm. Giới hạn tốc độ chỉ là lớp bổ sung.

## 6. Crash Recovery
- `save()` hiện chỉ đánh dấu dirty; cần durable barrier qua checkpoint, chứa cả hai role và receipt trong cùng snapshot JSON hoặc cùng SQL transaction; chỉ ACK success khi barrier xác nhận commit chứa receipt.
- Trước khi publish phải có checkpoint bền vững chứa trạng thái gốc hai bên; sau đó publish đồng bộ như mục 4. Bản nháp/reservation không được ghi thành tài sản trung gian.
- Crash trước durable commit: nạp snapshot gốc, hủy phiên, tài sản thuộc chủ cũ; crash sau commit: nạp cả hai trạng thái mới và receipt, không đổi đồ lần nữa dù chưa gửi ACK.
- Persistence lỗi hoặc kết quả commit chưa rõ: giữ khóa ở `committing/recovering`, đọc receipt/revision hoặc retry có kiểm soát; không rollback rồi cho chơi tiếp khi storage có thể đã commit.
- Recovery hoàn tất trước login; kiểm tra receipt hai bên khớp, bất nhất thì cô lập để xử lý, không tự refund. Phạm vi là process crash; mất điện/hỏng ổ cần bảo đảm storage riêng, đặc biệt fsync thư mục trên Windows.

## 7. Giới hạn và phạm vi hỗ trợ
- Tối đa 5 dòng item mỗi bên (10 dòng/phiên), một slot nguồn chỉ xuất hiện một lần; count từ 1 đến min(số đang sở hữu, stack limit của item), kiểm tra trên trạng thái sau khi trừ đồ gửi.
- Tối đa 2.147.483.647 đồng mỗi bên/phiên; số nguyên an toàn, không âm/NaN/Infinity; số dư cuối = số dư đầu − gửi + nhận, nằm trong 0…Number.MAX_SAFE_INTEGER và không vượt giới hạn wire.
- Cả hai tối thiểu level 20, còn sống, online, cùng scene và cách ≤ 6 ô; kiểm tra khi Request, Answer và commit. Đây là chính sách Phase 2 đề xuất, chưa phải giới hạn code hiện tại.
- Phase 2 chỉ item + đồng: reject Vàng khác 0 trong Money và mọi AddMount/RemoveMount (action 7/8), báo chưa hỗ trợ; không âm thầm bỏ trường vàng hoặc chuyển nó thành đồng.
- Chỉ nhận item không khóa (`bind === false`) trong túi, thuộc allowlist không có metadata riêng; reject trang bị/instance đặc biệt đến khi tx hỗ trợ bảo toàn toàn bộ thuộc tính. Reject phiên cả hai không đưa tài sản; không thu phí.
