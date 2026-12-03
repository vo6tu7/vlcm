# Gameplay — Các quyết định thiết kế đã chốt

Ngày chốt: **2026-11-28**. Các hành vi dưới đây là quyết định có chủ đích; không tự đổi khi sửa lỗi hoặc refactor.

## 1. Quest boss credit — LAST HIT

Quest progress được tính cho **người kết liễu boss (LAST HIT)**, không theo tổng damage contribution. Người kết liễu phải đang có nhiệm vụ phù hợp và đáp ứng điều kiện scene của mục tiêu.

Boss dùng chung trong scene, nhưng quest credit không chia sẻ tự động cho người đứng gần hoặc thành viên tổ đội. Nếu B kết liễu thì A không được cộng progress chỉ vì cùng đánh hoặc đang cùng nhiệm vụ.

Đây là **quyết định chống farm có chủ đích, không phải bug**. Muốn đổi sang chia sẻ theo tổ đội hoặc damage contribution phải có quyết định thiết kế mới và test tương ứng.

## 2. Ni Ma Tinh respawn — 5 giây

Ni Ma Tinh, mục tiêu của quest **12100 — Kẻ Địch Tập Kích**, hiện hồi sinh sau **5 giây**. Gọi lại luồng ensure spawn không tạo boss trùng, hồi đầy HP hoặc rút ngắn thời gian chờ hồi sinh.

Nếu cộng đồng phản ánh có thể farm quá dễ, có thể cân nhắc tăng respawn lên **30–60 giây**. Đây là phương án tương lai, **chưa áp dụng**; không tự thay đổi mốc 5 giây trong một bản sửa lỗi khác.

## 3. Death state policy — default-deny

Khi nhân vật có **HP <= 0**, mọi packet ngoài whitelist **`DEAD_ALLOWED_PACKETS`** đều bị từ chối, bao gồm mọi packet mutating chưa phân loại. Không dùng blacklist mutating làm cơ chế quyết định duy nhất vì packet mới có thể chưa nằm trong danh sách đó.

Whitelist cho phép UI, chat, heartbeat, các query read-only và khởi tạo/cache nội bộ được duyệt, cùng các packet điều khiển cần thiết để luồng hồi sinh hợp lệ tiếp tục hoạt động. Các packet có cả query và mutation chỉ được phép với đúng read sub-action đã kiểm tra.

Khi chết, server gửi `111` (trạng thái xác và tọa độ) rồi `680` (bảng hồi sinh, thời gian chờ 30 giây). Client gửi `657/1` để dùng một Hoa Hồng hồi sinh tại chỗ, hoặc `657/2` để về thành; ngoài phó bản là Tương Dương (20002), trong phó bản là vị trí trở về đã lưu. Server gửi `115` để nhân vật đứng dậy và `681` để đóng bảng, chỉ sau khi cập nhật trạng thái/vật phẩm thành công. Không tự hồi sau 4 giây khi bảng đang chờ lựa chọn. Timer cũ chỉ dùng để phục hồi trạng thái legacy chưa có bảng.

`SceneReady` (packet 2) vẫn được phép; nhân vật chết khi đăng nhập lại nhận lại `111/680`. `657` chỉ được whitelist với đúng một byte mode 1 hoặc 2. Không thêm ID hồi sinh phỏng đoán vào whitelist.

**Packet mới thêm PHẢI được phân loại rõ.** Chỉ thêm vào whitelist sau khi xác nhận thao tác được phép khi chết và có test; nếu chưa được duyệt thì mặc định bị chặn khi chết. Packet mutating phải tiếp tục bị chặn.

Mỗi lần từ chối vì death state ghi warning bằng `console.warn` với nhãn `[death-state] rejected`, packet ID và role ID; không ghi token hoặc nội dung payload.
