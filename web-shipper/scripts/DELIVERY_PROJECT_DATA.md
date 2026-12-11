# Dữ liệu giao hàng phục vụ đồ án

`delivery-project-data.json` định nghĩa bộ dữ liệu lưu bền trong PostgreSQL local. Các tên, liên hệ, cửa hàng và giao dịch được xây dựng cho đồ án; không phải doanh thu hay hoạt động mua hàng có thật. Không gắn chữ “demo” vào nội dung mới hiển thị cho người dùng. Không gọi hoặc gửi thông báo đến các số liên hệ trong bộ dữ liệu.

Điểm lấy: **GreenPlus Tân Định**, tại khu vực chợ Tân Định. Ba điểm nhận tham chiếu địa điểm công cộng UEH A/B/D. Việc dùng địa điểm không thể hiện quan hệ thương mại với trường/chợ. Địa chỉ có nguồn tham chiếu trong JSON. Tọa độ Photon/OpenStreetMap là tâm đối tượng địa điểm đã đối chiếu tên/loại/thành phố, chưa xác minh lối vào cho phương tiện.

## Nội dung

- Một cửa hàng mới, quản lý và shipper riêng; ba tài khoản khách hàng và ba địa chỉ mặc định.
- Ba danh mục, sáu sản phẩm có ảnh/đơn vị/giá, nhà cung cấp, sáu lô hàng, tồn kho và giao dịch nhập/xuất.
- Sáu đơn COD tạo bằng RPC `checkout_cart` hiện có: hai `assigned`, một `picked_up`, hai `delivering`, một `delivered`.
- Đơn lịch sử hoàn tất qua trigger giao hàng; thanh toán và lượng tồn được chuẩn bị tương ứng. Các đơn đang xử lý vẫn có khoản COD chờ thanh toán và tồn giữ chỗ.
- Đơn không có ETA: không thêm giờ hẹn giao giả. Thời điểm đặt/lấy/giao có thứ tự hợp lý. Hạn dùng của hàng tươi có thật theo lô, không kéo dài nhiều năm chỉ để phục vụ báo cáo. Lịch sử đơn vẫn được lưu sau khi lô hết hạn.

## Chạy an toàn

Chỉ dùng Supabase local `127.0.0.1:54321` / PostgreSQL `127.0.0.1:54322`, với schema và tài khoản postgres local đã có. Script không đổi migration, policy, role, cấu hình hay dữ liệu cũ. Công cụ `pg` nằm trong cache local đã có, không thêm dependency ứng dụng.

Trên máy khác, cache này không có trong Git. Nếu cần dùng script, chuẩn bị riêng công cụ local từ thư mục gốc repo (không cần chạy lại nếu đã có):

```powershell
npm install --prefix .cache/multi-store-tools --no-save --ignore-scripts pg@8.23.1
```

Lệnh trên chỉ chuẩn bị công cụ `pg` cho script, không cài dependency vào các ứng dụng. Cần có `web-shipper/.env.local` của máy đó và Supabase local đúng cổng/schema trước khi chạy. Không sao chép `.env.local` hoặc thư mục `artifacts/shipper-project-data/` của người khác. Git chỉ cung cấp định nghĩa/script, không chuyển dữ liệu PostgreSQL đã nhập trên máy tác giả. Đây là hướng dẫn cho người cần tái lập; không tự chạy script khi kéo code về.

Đặt biến môi trường `GREENPLUS_PROJECT_PASSWORD` trước khi chạy (12–128 ký tự, có chữ hoa, chữ thường, số và ký hiệu). Có thể dùng cùng mật khẩu tài khoản local đã được người dùng chọn; không đưa mật khẩu vào lệnh lưu lịch sử hoặc commit.

```powershell
node web-shipper/scripts/prepare-delivery-project-data.mjs --local
node web-shipper/scripts/prepare-delivery-project-data.mjs --local --apply
```

Lệnh đầu thực hiện transaction rồi **ROLLBACK**; lệnh sau mới **COMMIT**. Cả hai kiểm tra tổng tiền, thanh toán, tồn kho/giữ chỗ, quan hệ cửa hàng và phân công; so sánh toàn bộ bản ghi public trước/sau để từ chối mọi thay đổi lên bản ghi có sẵn. Một lỗi sẽ rollback toàn bộ transaction. Không tắt trigger hay bỏ qua ràng buộc.

Chạy lại khi cửa hàng đã tồn tại cùng manifest chỉ đọc và báo hiện trạng; không tạo thêm đơn, không đưa trạng thái đã kiểm tra tay về ban đầu. Mã định danh/địa chỉ email trùng ngoài dự kiến làm lệnh thất bại.

## Bằng chứng và khôi phục

Tệp riêng tư nằm tại `artifacts/shipper-project-data/` (đã được gitignore):

- `preview.json`: kết quả thử rồi rollback, mã đơn trong đây không tồn tại sau rollback.
- `result.json`: kết quả đã commit, mã đơn thật dùng để tra cứu.
- `credentials.local.json`: tài khoản và mật khẩu local, không đưa vào tài liệu công khai/commit.
- `manifest.local.json`: danh sách chính xác bản ghi mới, bao gồm bản ghi phụ sinh bởi trigger và hash mật khẩu mới; dùng để đối chiếu/khôi phục riêng bộ này.
- `api-verification.json`: kết quả đọc danh sách và bản đồ bằng tài khoản shipper mới.

Khi cần khôi phục, trước hết sao lưu hiện trạng. Chỉ xử lý các ID thuộc manifest; kiểm tra quan hệ mới phát sinh trước khi xóa. Nếu đã có thao tác tay/đơn mới thì không xóa theo `store_id` một cách mù quáng. Hoàn nguyên trong một transaction theo thứ tự phụ thuộc (phiên/tọa độ/ledger/checkout/thanh toán/delivery/order_items/orders/cart/kho/giá/lô/sản phẩm/danh mục/cấu hình/membership/cửa hàng/tài khoản), kiểm tra lại rồi mới commit. Quan hệ vòng `stores.manager_id` và `users.store_id` cần được xử lý trên tài khoản mới trước khi xóa cửa hàng. Không reset database, không seed lại toàn bộ và không lùi trạng thái đơn cũ. Chưa thực thi xóa/khôi phục trong lần chuẩn bị này.

Việc thêm cửa hàng active làm nó xuất hiện trong danh sách cửa hàng local theo hành vi hệ thống sẵn có. Source customer/admin không thay đổi; lịch sử, giỏ hàng và dữ liệu của các tài khoản cũ không được sửa.
