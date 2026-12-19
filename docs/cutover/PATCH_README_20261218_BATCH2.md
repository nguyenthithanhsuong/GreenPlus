# GreenPlus — Changes-only Batch 2, 18/12/2026

Baseline chính xác: GreenPlus_Source_2026-12-18.zip, worktree c1619b60 bao gồm 25 thay đổi do Codex lưu. Manifest Batch 2 liệt kê hash trước/sau; nếu đã chỉnh file sau thời điểm xuất ZIP, kiểm tra diff để merge, không ghi đè mù quáng.

## Nội dung

- Không thay đổi 27 lịch sử migration đã pin. Migration 0028 mới đưa quote và commit qua cùng transaction tính tiền hàng sau promotion percentage, fee theo đường đi và km bands, minimum/free threshold, FEFO và stock reservation. Browser không cung cấp fee/stock/price; expectedTotal là điều kiện xác nhận giá thay đổi.
- Selected checkout không động item khác; buy-now không tạo giỏ tạm (đặc biệt bỏ nhiều request tạo/xóa giỏ tạm ở Online). Cả canonical gateway và Online dùng cùng SQL; checkout replay trước khi gọi router. Old RPC được giữ nguyên cho rollback; không dùng direct old path cho 3 route checkout active.
- Không tự apply production. Không có thay đổi .env, node_modules, build cache, Docker volume/backup. Không xóa file.
- Current release gate vẫn NO GO. UC19/UC43/A04/A05 không được đánh PASS E2E khi chưa chạy DB/ứng dụng thật. Voucher/points, refund/payment gateway và các UC khác không nằm trong tính năng mới của batch này.

## Áp dụng (Windows)

1. Lưu commit/backup các thay đổi hiện tại. Dừng portal dev đang chạy, không stop/xóa DB hay volume chỉ vì áp patch. Bảo đảm không có checkout đang thực hiện/đang chờ retry; kiểm tra order history trước khi retry checkout cũ (fingerprint client đã đổi; DB chặn collision legacy theo key cũ).
2. Giải nén ZIP thẳng vào root repo, confirm overwrite đúng các file có hash baseline. Không cài lại dependencies nếu chúng vẫn hợp lệ.
3. Kiểm tra tĩnh:
   ```powershell
   npm run supabase:migrations:check
   npm run docker:full-plan
   node scripts/ci/validate-ci.mjs
   node --experimental-strip-types --test --test-concurrency=1 --test-timeout=60000 tests/routed-checkout.test.mjs tests/canonical-client-commerce.test.mjs tests/road-routing-shipping.test.mjs tests/shipping-fee-authoritative.test.mjs tests/persistent-dev-quickstart.test.mjs tests/cutover-evidence.test.mjs
   ```
4. **Trước khi update dữ liệu thật**, chạy fixture cách ly PostgreSQL 17 (Docker Desktop chạy và đã có image postgres:17-alpine). Fixture tạo container ngẫu nhiên, không port/volume persistent, tự dừng. Nếu thất bại, dừng ở đây và gửi log; không bỏ verifier.
   ```powershell
   node tests/e2e/cutover-postgres-fixture.mjs
   ```
5. Sau khi fixture PASS, backup/dry-run và dùng luồng migration/update được review cho đúng staging provider. Online: 0028 là manual migration; dùng migration gate/report và quyền staging đã xác minh, không tự push production. Canonical: sau khi review migration plan, dùng workflow explicit update hiện có (không phải quick-start tự động); kiểm tra gateway đã reload SQL wrapper mới và cả fixed/dynamic tenants đã áp 0028. GREENPLUS_ROAD_ROUTING_URL cần dùng cấu hình server đã có từ batch agent trước; xem road-routing.mjs và env example, không thêm secret vào Git.
6. Chạy `npm run dev:supabase` và `npm run dev:docker` riêng từng mode, ghi readiness và quote/selected/buy-now/order/payment/cancellation side effects. Tiếp tục A15 lint/typecheck/build/E2E; cutover:check phải fail cho đến khi ledger có đủ bằng chứng thật.
7. Rollback code bằng commit trước patch nếu cần, không xóa 0028 đã áp hoặc rollback migration bằng cách ghi đè lịch sử. 0028 chỉ thêm functions. Đối soát order/stock/payment đã commit trước khi retry.

Chi tiết: PROGRESS_REVIEW_20261218_BATCH2.md và PATCH_MANIFEST_20261218_BATCH2.json (manifest không tự hash chính nó).
