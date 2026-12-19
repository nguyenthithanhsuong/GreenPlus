# Đánh giá cutover — 18/12/2026 — Batch 2

**Kết luận: NO GO.** Baseline: `GreenPlus_Source_2026-12-18.zip` SHA-256 `6f541fc124931a96f628198d7b9898d0f5189f9eb6a91df81808adcbfdc03f88`, HEAD do owner cung cấp `c1619b60`, 19 file modified + 6 untracked của Codex đã có trong ZIP. Không có lịch sử Git, .env, dependencies, Docker CLI/daemon hay PostgreSQL trong môi trường rà soát này. Không kết luận đã nghiệm thu từ tên file hoặc mã nguồn.

## Đánh giá theo toàn bộ 53 UC

Bảng là phân loại mức độ hiện diện code và những tiêu chí chưa chứng minh, không phải kết quả PASS. Kiến trúc ba tier và ba portal có thể đạt mục tiêu tương đương của đặc tả; không yêu cầu đổi tên hoặc viết lại chỉ để giống tài liệu.

| UC | Bằng chứng source hiện diện | Phần chưa chứng minh / cần hoàn thiện |
|---|---|---|
| 01–04, 38 | `packages/supabase-shared/src/{identity-crypto,account-actions}.mjs`, canonical identity, các portal login/account-security, migration 0024 | Đăng ký/OAuth/reset email thật, MFA bắt buộc đúng role, revoke và negative E2E trên từng provider; không xác nhận mọi phương thức đã đủ chỉ vì tồn tại UI. |
| 05 | Trang Client notification-setting, PWA, SSE; mobile README ghi không đảm bảo FCM notification | Push nền thật, đăng ký token/subscription, preference, fanout, retry/revoke; SSE không thay push. |
| 06 | Theme trong các portal và shared support UI | Theme consistency có test nền lỗi; kiểm tra contrast, persist và mobile. |
| 07–11 | Canonical provision/gateway/identity, tenant routing, Admin roles/users/store management | Lifecycle và control plane hiện diện; nghiệm thu các physical layouts, permission revocation và store switch; D1/D2 thực phải chạy lại. |
| 12–16 | Admin suppliers/categories/products/prices/batches/inventory; canonical business APIs | Kiểm tra partner approval và dependency constraints, time-effective price, stock ledger, expired/oversell; migration 0028 bổ sung lựa chọn giá hiệu lực và FEFO cho checkout. |
| 17–18 | Admin orders/delivery-tracking, Shipper deliveries APIs, canonical delivery RPC | Kiểm chứng assignment/capacity, order transition và reassignment/timeout; refund/return chưa có bằng chứng. |
| 19 | Admin settings/shipping, road-routing, shipping config, migration 0028 | Đã nối cùng RPC cho quote/commit; cần PostgreSQL và UI smoke trên từng provider, route endpoint được phép. |
| 20–21 | Admin greencreators/complaints, AI complaints, Client community modules | Kiểm chứng moderation, public visibility, AI classification/retry và tenant parity. |
| 22–23 | Admin customers/reports, backend commerce/report API | Đối soát totals thực, time filters, scope và export. |
| 24–26 | Admin audit page, transactional outbox, account-security modules | Chưa xác nhận audit before/after atomic, rule-based security alert delivery, allowlisted replay/undo với version conflict. |
| 27–29 | AI Assist FastAPI, Admin AI forecasts/promotions/knowledge, migration 0016 và 0017 | Có inference/approval/knowledge flows; cần actual model, durable decisions, tenant scope, outage; checkout chỉ giữ pricing percentage đang được triển khai. |
| 30 | Admin `api/ai/cron` và `backend/modules/ai-assist/cron.ts` | Trigger maintenance có thực nhưng giới hạn 30 cửa hàng, không chứng minh durable scheduler, job/retry/idempotency và retraining cadence. |
| 31, 53 | Loyalty migration 0024, Client loyalty service và award API | Award theo order có ledger; chưa có bằng chứng configurable tier/voucher/redemption atomic, stacking, reversal và multi-provider. 0028 không thay phần này. |
| 32 | Shipper availability API, availability DB migration | Kiểm tra reconnect và dispatch filter/capacity. |
| 33 | Delivery assignment và status API | Chưa thấy luồng accept/reject có deadline và requeue hoàn chỉnh trên active routes. |
| 34 | Shipper delivery map API | Chưa chứng minh route multi-stop thật, route order/geometry thay đổi theo queue. |
| 35–37 | Shipper status/position APIs, Client order state, Admin delivery/payment | Kiểm tra proof policy, contact PII, settlement ledger và payment reconciliation; delivered không đồng nghĩa settle COD. |
| 39–40 | Client catalog/product/category/store picker, tenant scoped cart | Có nghiệp vụ; cần chứng minh chuyển store, search/stock/price/pagination và location permission. |
| 41–42 | QR/traceability, saved addresses, location search/geocode | Cần camera thực, invalid QR, default address, ownership và tọa độ đã xác minh. |
| 43 | Client cart/quick checkout, canonical action, shared shipping; migration 0028 | Selected/buy-now/full cart mới chung DB RPC, không tạo giỏ tạm; price + fee + stock + payment transaction. Chưa hoàn thành voucher/points, DB chạy thật và UI E2E. |
| 44 | Payment Strategy + COD; `momo.strategy.ts`, `vnpay.strategy.ts` trả false placeholder | Thiếu provider online thực, signed webhook, amount binding, sandbox/reconciliation/refund; không tính COD là online gateway. |
| 45–46 | Migration 0027, order detail/history, delivery position/SSE | Codex trước ghi test cancellation thật trên PG17; batch mới chưa chạy DB. Paid/refund, approval, actual device GPS/reconnect và scope còn cần nghiệm thu. |
| 47 | Client subscriptions page/service/repository | Chưa chứng minh due scheduler tạo order, consented payment, hai chu kỳ, retry/skip và idempotency. |
| 48–50 | Client reviews, complaints, blogs/community/posts, Admin moderation | Cần E2E role/eligibility, media scope, moderation + AI outage, canonical parity. |
| 51–52 | Shared AI guest/chat/recipe, AI Assist, Client recipes | Cần thực tế context grounding, order ownership, recipe SKU/quantity/cardinality, correct store cart, failure handling. |

## Môi trường và release

- D1: agent trước dừng tại readiness 503/timeout. Không sử dụng báo cáo lịch sử D1 PASS làm PASS cho revision mới.
- D2 Basic/Pro/Enterprise: agent trước chạy fixture PostgreSQL 17 qua 0027. Gateway/fixed PostgreSQL đang stopped theo log trước; không có live D2 mới.
- D3: inventory/readiness trước có redirect hoặc timeout; chưa xác nhận application traffic.
- D4: chưa kiểm chứng bridge hosted/tunnel đúng backend có scope.
- Android/iOS: PWA/TWA là implementation tương đương nếu chạy thiết bị thực và thực hiện được chức năng; không có device evidence.
- 98 hàng nghiệm thu (53 UC + 33 A + 4 D + 8 G): validator nhận 0 PASS, 98 NOT TESTED, 0 INVALID. Không sửa thành PASS bằng unit test/mocked RPC.
- A01–A33: ledger là nguồn trạng thái nghiệm thu, ưu tiên A04/A05/UC19/UC43 sau patch, A06/UC45 cancellation, A10 audit cross-provider; A12/A13 D1/D2, A27/A28 hosted, A15 CI. Các A khác chưa có evidence candidate mới.

## Batch 2 kiểm thử source

- Node 24, 150 file unit/contract/static được chạy tuần tự, mỗi file có giới hạn 25 giây: 128 file exit 0, 22 exit 1; 677 assertion PASS, 28 FAIL, không timeout.
- Những 22 file còn lỗi cũng exit 1 trên ZIP gốc; đối chiếu cùng file, không khẳng định mọi lỗi đều là regression cũ hoặc chỉ là môi trường. Một số thiếu dependency (TypeScript, Supabase SDK); các file khác có assertion thực cần điều tra.
- Kiểm tra static migration 28/28 (27 file cũ không đổi), `node scripts/ci/validate-ci.mjs` và `node scripts/three-tier-full-schema.mjs --plan` PASS. Ledger validator: 0/98 PASS, gate không đạt.
- Fixture PostgreSQL mới đã được mở rộng để kiểm chứng 0026→0028 trên ba layout, fee/promo/FEFO, side effects, concurrency, retry, ownership và cancellation. Lệnh chạy trong môi trường này báo `spawnSync docker ENOENT`; không ghi PASS. Full npm lint/typecheck/build và live portal/device chưa chạy.

### Test file lỗi cả baseline và patch

- `tests/ai-client-chat-screen-consistency.test.mjs`
- `tests/canonical-demo-bootstrap.test.mjs`
- `tests/ci-nov17-regression.test.mjs`
- `tests/client-boundary-regression.test.mjs`
- `tests/customer-commerce-summary.test.mjs`
- `tests/customer-reminder-store.test.mjs`
- `tests/final-quality-security.test.mjs`
- `tests/live-support-contract.test.mjs`
- `tests/portal-session-page-security.test.mjs`
- `tests/project-tools-cli.test.mjs`
- `tests/release-regression.test.mjs`
- `tests/repo-maintenance.test.mjs`
- `tests/shipper-mobile-qr.test.mjs`
- `tests/shipper-server-client-icon-boundary.test.mjs`
- `tests/shipper-store-location.test.mjs`
- `tests/theme-and-interface-contract.test.mjs`
- `tests/three-tier-commerce-slice.test.mjs`
- `tests/three-tier-mode-setting.test.mjs`
- `tests/web-client-store-cart-multitenant.test.mjs`
- `web-shipper/tests/pwa-ssr.test.mjs`
- `web-shipper/tests/shipper-profile-security.test.mjs`
- `web-shipper/tests/shipper-ui-consistency.test.mjs`

Xử lý các assertion/dependency này trước khi A15 được PASS; không làm chúng xanh bằng việc nới điều kiện nghiệm thu.

## Follow-up after owner ran the PostgreSQL fixture

Owner independently reran node tests/e2e/cutover-postgres-fixture.mjs; all emitted shared-public, Pro schema and Enterprise database assertions passed and PowerShell reported $LASTEXITCODE = 0. This converts the isolated PG17 fixture outcome from environment-blocked to owner-confirmed success. It does not upgrade the live D1/D2 API/UI status.

A source review then found one incomplete user-facing part of UC19: although Batch 2's SQL and API accepted free_from, Manager could not edit it, and page copy claimed the threshold was not applied. Batch 3 adds the input and accurate state copy. Targeted tests cover the UI contract and threshold boundaries. Actual Admin save/read and customer checkout remain to be exercised in both providers.
