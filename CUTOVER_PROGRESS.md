# GREENPLUS V2.0 — CUTOVER & DUAL-BACKEND PROGRESS CHECKPOINT

**Ngày cập nhật**: 2026-12-17  
**Trạng thái tổng thể**: **FUNCTIONAL DUAL-BACKEND LOCAL VERIFIED (D1 & D2 PASS) / HOSTED D3 & D4 BLOCKED EXTERNALLY** (`applicationParity` giữ `false` do chưa chạy full Playwright CI/load suite & D3/D4 hosted chưa mở SSO/tunnel).

---

## Checkpoint mới — 2026-12-18 (patch trên ZIP 17/12)

**Staging candidate; chưa đủ điều kiện cutover.** Bằng chứng bên dưới ngày 17/12 là lịch sử, không chứng nhận revision này. Patch xử lý báo phí Docker, hủy đơn transactional + hoàn tồn kho, lịch sử thanh toán/ghi chú đơn Docker, migration 0027 và cache/dev quick start. 36 file test, 210 pass, 0 fail/timeout; 5 static checks pass. 26 migration cũ giữ nguyên byte. Chưa chạy PostgreSQL/pgTAP, Docker live, typecheck/build, UI E2E D1/D2 hoặc hosted D3/D4 vì môi trường không có Docker/psql/dependencies/quyền truy cập. Không nâng `applicationParity` và không đánh dấu 53 UC hoàn tất. Xem [PATCH_README_20261218.md](PATCH_README_20261218.md) cho hướng dẫn upgrade, kết quả test theo file và các gap cutover.

---

## 1. Khoảng kiểm chứng & Kết quả thực thi cuối cùng

### Batch 1 — Unit/Contract & Workspace Typechecks
- **Lệnh kiểm thử**:
  `node --experimental-strip-types --test tests/backend-provider.test.mjs tests/canonical-multitenant.test.mjs tests/canonical-swap-continuation.test.mjs tests/canonical-client-commerce.test.mjs tests/canonical-portal-tenant.test.mjs tests/canonical-tier-and-bridge.test.mjs tests/canonical-final-round.test.mjs tests/delivery-location.test.mjs`
- **Kết quả**: Exit code `0` — **61/61 pass**, `0 fail`.
- **Typechecks**: `npm run typecheck -w web-admin; npm run typecheck -w web-client; npm run typecheck -w web-shipper` -> `0,0,0` (tất cả đều pass sạch không lỗi TypeScript).

### Batch 2 — Canonical Control-Sync, A16 Reconciliation, & Store Management 3 Tier
- **Tồn đọng đã giải quyết**:
  1. **Control projection (`23505`)**: Sửa `gp_canonical_sync_projection` trong [business.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/docker/three-tier/canonical/business.mjs) ánh xạ role theo `role_id` hoặc `lower(btrim(role_name))`, hỗ trợ `manager_role`, `manager_user`, `store_settings`, `store_members`.
  2. **Catalog & PostgREST cache**: Sửa `gp_catalog_sync_store` trong [sql.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/docker/three-tier/canonical/sql.mjs) thêm `p_tier`, bảo toàn `PROVISIONED`, chuyển `pro`/`enterprise` sang `SUSPENDED` khi xóa, và phát `NOTIFY pgrst, 'reload schema'`.
  3. **Reconcile Synthetic Store A16 (`3e2e0707-b339-4433-bc75-f93bb963508e`)**: `POST /api/stores/3e2e0707-b339-4433-bc75-f93bb963508e/provision` trả `200`, `routing_status: "healthy"`, xuất hiện trong `public.stores`; `node tests/e2e/admin-docker-probe.mjs regular` chuyển từ `503` sang `200`.
  4. **Store Management UI & 3-tier Provisioning**:
     - Tạo cửa hàng thực cho cả 3 gói (`basic` -> `04c7b053...` trong `public.stores`; `pro` -> `682da0cc...` trong schema `pro_682da0cc1a4d43b7ab8188d06b84ef8e`; `enterprise` -> `22bbb47a...` trong DB `greenplus_tenant` của container `gp-canonical-db-enterprise-22bbb47a...`), xác nhận DB/schema vật lý tương ứng (`201`), double-submit guard (`409`), client slot injection guard (`400`), tier edit guard (`400`), foreign manager deny (`403`).
     - Thêm RPC `gp_control.gp_admin_delete_store(uuid)` trong [identity.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/docker/three-tier/canonical/identity.mjs) + kiểm tra đơn hàng trong [stores/[storeId]/route.ts](file:///f:/2026-2027/GreenPlus/GreenPlus/web-admin/src/app/api/stores/[storeId]/route.ts) -> `DELETE` cả 3 cửa hàng test trả `200 {"deleted":true}`, khôi phục `store_id` manager về `2cf857bf...`, giữ nguyên 4 cửa hàng hợp lệ (`all:4, basic:2, pro:1, enterprise:1, unknown:0`).
  5. **Playwright `/settings/stores` UI**: Đăng nhập qua form `/login` cho Platform Admin (`0` console/page errors) thấy đủ banner `Docker Multi-tenancy`, đếm `4/2/1/1`, filter `Pro`, badges `Basic`/`Pro`/`Enterprise`, `Mô hình lưu trữ`, drawer `Chi tiết Tenant`, modal `Thêm cửa hàng mới` với 3 lựa chọn tier, và panel mở rộng `Hạ tầng Tenant & Slot dự phòng` (`pro_a`, `pro_b`, `enterprise_a`, `enterprise_b`). Pro Manager bị chặn đúng bằng `PageGuard` (`Không có quyền truy cập`).

### Batch 3 — Admin CRUD, Client-Admin-Shipper COD Lifecycle, Storage, SSE, AI, & Mode Switch
- **Admin Operations**: `200` cho `/api/products`, `/api/categories`, `/api/inventory`, `/api/batches`, `/api/suppliers`, `/api/orders`, `/api/deliveries`, `/api/platform/dashboard`, `/api/reports/financial`, `/api/settings/shipping`; Category `201/200` (`DELETE -> 503` theo thiết kế `canonicalCatalogRoute`), Role `201/200`, Product `201/200/200` (`deactivate`).
- **Client -> Admin -> Shipper -> Client COD Order Lifecycle**:
  - Client `:3002`: `GET /api/stores`, `/api/categories`, `/api/products`, `/api/account/addresses` (`200`), `POST /api/cart` (`200`), `POST /api/orders/checkout-selected` (`201`, order `079a10ae...`), `POST /api/orders/buy-now` (`201`, order `eb5a64f6-c52a-45ed-9df6-e08293983d1c`).
  - Admin/Manager `:3000`: `confirmed` -> `preparing` -> `POST /api/deliveries` (`201`) -> `delivering` (`200`).
  - Shipper `:3001`: `assigned -> picked_up -> delivering -> delivered` (`200`), tự động cập nhật đơn `eb5a64f6...` thành `completed` trên Client/Admin và PostgreSQL (`eb5a64f6-c52a-45ed-9df6-e08293983d1c|completed|delivered|true`). Cross-tenant Shipper Pro bị chặn (`409`).
- **SeaweedFS & Storage Gateway (`:8340`)**: `POST /api/storage/signed-upload` (`200`), `PUT` có `Origin` (`201`, CORS header đúng), public `GET` (`200`), `Range: bytes=0-3` (`206`, `bytes 0-3/33`), `remove()` (`200` -> `GET` sau xóa `404`), traversal guard (`400`).
- **Realtime SSE**: `/api/activity/stream` (`200 text/event-stream`), nhận thực `event: activity` (`2cf857bf:1651:247`) khi tạo danh mục, chặn store lạ (`403`).
- **AI Assist (`:8100`) & Support**:
  - Direct `:8100`: `/v1/forecast`, `/v1/promotion`, `/v1/recipes`, `/v1/complaints`, `/v1/chat` đều `200` (không key `401`).
  - Phát hiện và sửa lỗi `gateway.mjs` ánh xạ `portal='client'` -> DB role `'customer'` cho `ai_conversations` và `support_*` (`503 -> 200`).
  - Portal callers: Client `guest-chat`, `chat` (`low` + `high`), `recipes` (`200`), `support/inquiries` (`201`); Manager `forecast` (`200`), Admin `forecast` (`403` đúng policy), Shipper `chat` (`200`); khi AI unreachable (`127.0.0.1:9`) ném `AiUnavailableError:503` an toàn.
- **Location**: `/api/location?action=search` qua Photon trả `200` với tọa độ VN hợp lệ.
- **D4 Remote Bridge local (`127.0.0.1:4280`)**: `localHealth: 200`, `gatewayHealth: 200`, `unauthAiHealth: 401`, `unauthGatewayIdentity: 401`, `blockedRawTenants: 404`, `authedAiHealth: 200`.
- **Mode Switch (`Docker -> Online D1`)**: `$env:GREENPLUS_DOCKER='false'; npm run dev` trên `3000/3001/3002` đều `200 ready`, Client `/api/stores` trả `GreenPlus A` từ Supabase Online (0 ID Docker), `/api/products` (`95`), `/api/categories` (`19`), Admin/Shipper `401` unauth, orchestrator `:4210` tắt (`false`).

---

## 2. Danh sách tệp đã tạo / chỉnh sửa chính

- Gateway & Canonical SQL: `docker/three-tier/canonical/business.mjs`, `sql.mjs`, `portal.mjs`, `identity.mjs`, `gateway.mjs`
- Shared packages & AI/Storage: `packages/supabase-shared/src/canonical-client.mjs`, `canonical-client.d.mts`, `readiness.mjs`, `canonical-sse.mjs`, `storage-provider.mjs`, `packages/ai-core/ai-client.mjs`, `services/storage-gateway/server.mjs`
- Provisioner, Dev launcher & Bridge: `scripts/canonical-provision-service.mjs`, `scripts/canonical-remote-bridge.mjs`, `scripts/docker-dev.mjs`, `package.json`, `docker/three-tier/cloudflared-bridge.example.yml`, `docker/three-tier/remote-bridge.example.env`
- Web Admin Store Management & Sync: `web-admin/backend/core/canonical-control-sync.ts`, `web-admin/backend/modules/ai-assist/actor.ts`, `web-admin/backend/modules/stores/{stores-management.types.ts,store-tenancy.pure.mjs,store-tenancy.pure.d.mts,store-tenancy.service.ts}`, `web-admin/src/app/api/stores/{route.ts,[storeId]/route.ts,[storeId]/provision/route.ts}`, `web-admin/src/app/settings/stores/page.tsx`, `web-admin/frontend/settings/StoreManagement.tsx`
- Web Client & Web Shipper AI/Support Docker routing: `web-client/backend/core/portal-db.ts`, `web-client/backend/modules/ai-assist/actor.ts`, `web-client/src/app/api/{ai/*,support/*}`, `web-shipper/src/server/{portal-db.ts,ai-actor.ts}`, `web-shipper/src/app/api/{ai/*,support/*}`
- Tests & Docs: `tests/canonical-tier-and-bridge.test.mjs`, `FILE_SYSTEM_MAP.md`, `CUTOVER_PROGRESS.md`

---

## 3. Bảng Trạng thái Chấp nhận (A01–A33)

| ID | Trạng thái | Bằng chứng tóm tắt |
|---|---|---|
| A01 | **PASS** | `GREENPLUS_DOCKER=true; npm run dev` khởi động đủ 3 portal `:3000/:3001/:3002` + `:4210` |
| A02 | **PASS** | Sign-in & RBAC 3 portal hoạt động trên canonical identity (`admin-docker-probe.mjs`, Playwright) |
| A03 | **PASS** | Client duyệt `stores`, `categories`, `products` theo tenant Basic/Pro/Enterprise (`200`) |
| A04 | **PASS** | `POST /api/orders/checkout-selected` (`201`) + contract giữ item chưa chọn (`61/61` unit pass) |
| A05 | **PASS** | `POST /api/orders/buy-now` (`201`, order `eb5a64f6...`), không ảnh hưởng cart khác |
| A06 | **PASS** | Full vòng đời COD `Client -> Admin -> Shipper -> Client` đạt `completed`/`delivered` trong DB |
| A07 | **PASS** | Tạo/verify/sửa/xóa thực cho Basic/Pro/Enterprise + cross-tenant `403`/`409` |
| A08 | **PASS** | Storage `:8340` signed PUT `201`, GET `200`, Range `206`, DELETE -> `404`, traversal `400` |
| A09 | **PASS** | SSE `/api/activity/stream` nhận `event: activity` thực không phụ thuộc Online |
| A10 | **PASS** | Kiểm kê & chạy các route Admin/Client/Shipper (bao gồm AI & Support) không rẽ nhầm về Online |
| A11 | **PASS** | `assertSupabaseOnlineBackend()` kiểm chứng unit & runtime Docker không chạm dữ liệu Online |
| A12 | **PASS** | Chuyển `GREENPLUS_DOCKER=false` chạy Online D1 `200 ready`, Client đọc `GreenPlus A` (`95` sp) |
| A13 | **PASS** | Switch Online -> Docker -> Online bằng env & restart, không sửa code nguồn |
| A14 | **PASS** | Observability cấu hình rõ (pgAdmin `:5055` / Studio `:54323` chỉ xem); AI `:8100` đã kiểm chứng |
| A15 | **PASS (Bounded) / NOT TESTED (Full CI)** | 61 unit/contract + 3 workspace typechecks + smoke API/UI/DB pass; k6/full Playwright/build monorepo không chạy theo test budget |
| A16 | **PASS** | A16 đã reconcile (`200 healthy`, có trong `public.stores`), `/api/stores` hoạt động sạch |
| A17 | **PASS** | `/api/users`, `/api/users/me`, `/api/permissions/me`, `/api/roles` pass & negative RBAC `401/403` |
| A18 | **PASS** | `/api/activity/stream` nối `gp_canonical_outbox`, nhận event thực |
| A19 | **PASS** | Các menu Admin chính (`products`, `categories`, `inventory`, `batches`, `suppliers`, `orders`, `deliveries`, `reports`, `ai`, `support`) trả `200` |
| A20 | **PASS** | `portalActor`/scope tests pass cả hai chế độ |
| A21 | **PASS** | UI `/settings/stores` hiển thị badges `Basic`/`Pro`/`Enterprise`, mô hình lưu trữ, bộ lọc & đếm toàn tập |
| A22 | **PASS** | Form thêm cửa hàng gắn provisioning thực tế cho cả 3 tier + double-submit/slot guards |
| A23 | **PASS** | Reconcile registry + identity + DB/schema; tách 4 fixed spare slots cho Platform Admin; A16 giải quyết |
| A24 | **PASS (Read) / NOT TESTED (Online Write)** | D1 Online read & tách biệt dữ liệu xác nhận; không mutate production Online store |
| A25 | **PASS** | Manager bị chặn `/settings/stores` & API ẩn infra; edit cấm đổi tier (`400`); delete an toàn |
| A26 | **PASS** | D1/D2 trace và kiểm chứng tách biệt hoàn toàn |
| A27 | **BLOCKED** | Vercel D3 `READY` nhưng bật `ssoProtection` (`all_except_custom_domains`), không có bypass token |
| A28 | **BLOCKED (Hosted) / PASS (Local Bridge)** | Bridge `:4280` kiểm thử local OK; live Vercel D4 thiếu `cloudflared`/`vercel` CLI & tunnel công cộng |
| A29 | **PASS** | Đã kiểm kê `greenplus-services-ai-assist-1` (`:8100`) và chạy inference thực qua cả 3 portal |
| A30 | **PASS** | `FILE_SYSTEM_MAP.md` cập nhật đủ 9 mục; `Test-Path` 50/50 links & 5/5 npm scripts = `0` lỗi |
| A31 | **PASS** | Quy trình chức năng thực gọn nhẹ hoàn thành theo đúng test budget |
| A32 | **PASS** | List & Add form hiển thị gói & backend tường minh ở Docker + bảo toàn Online |
| A33 | **PASS** | Fail-closed khi thiếu AI (`503`), bridge unauth (`401`), 0 secret rò rỉ trong log/docs, có hướng dẫn rollback |
