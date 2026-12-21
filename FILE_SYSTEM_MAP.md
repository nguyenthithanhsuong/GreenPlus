# GREENPLUS V2.0 — BẢN ĐỒ HỆ THỐNG NGUỒN SỰ THẬT (`FILE_SYSTEM_MAP.md`)

## GPS/AI durable maintenance continuation (2026-12-20)

- `supabase/migrations/0034_durable_ai_maintenance.sql`: service-only job table/RPCs, atomic complaint queueing, GPS cleanup; Canonical source manifest now 34 migrations / 58 tables.
- `packages/ai-core/maintenance-worker.mjs`: validate job identity, lease, and AI output before persistence.
- `packages/supabase-shared/src/canonical-maintenance.mjs` → Canonical gateway exact maintenance control route; no browser-facing credential.
- `web-admin/backend/modules/ai-assist/cron.ts` → scheduled per-store work and cleanup; `web-client/src/app/api/complaints/route.ts` → tenant-scoped complaint RPC or Canonical business action.
- `tests/ai-durable-maintenance.test.mjs`, `tests/e2e/cutover-postgres-fixture.mjs`: contract and disposable SQL fixture respectively; the latter awaits owner execution for 0034.

## Batch 5 — Cổng hiện hành (2026-12-19)

| Workspace | Dev | Docker host | Vai trò |
|---|---:|---:|---|
| `web-admin` | 3000 | 3100 | Platform Admin |
| `web-manager` | 3001 | 3101 | Manager, Employee |
| `web-shipper` | 3002 | 3102 | Shipper |
| `web-client` | 3003 | 3103 | Client |

`web-manager` dùng các entry App Router riêng, chia sẻ nghiệp vụ và giao diện với `web-admin`. Phiên và lựa chọn cửa hàng có cookie riêng. `packages/supabase-shared/src/staff-surface.mjs` xác định phạm vi vai trò. `scripts/sync-manager-routes.mjs` đồng bộ entry và được kiểm tra trong CI. Nginx hỗ trợ `manager.localhost:8080`.

Các bảng cổng và kết quả kiểm thử lịch sử bên dưới thuộc các bản trước Batch 5.

## Current routing and storage checkpoint — 2026-12-19

GPS follow-up (2026-12-20) uses [0030](supabase/migrations/0030_live_delivery_fixes.sql), [shared fix validation](packages/location/delivery-fix.mjs), the Shipper [sharing hook](web-shipper/src/frontend/map/useDeliverySharing.ts), [position handler](web-shipper/src/app/api/shipper/deliveries/%5BorderId%5D/position/route.ts) and [multi-stop navigation](web-shipper/src/app/api/shipper/navigation/route.ts). The [Manager fleet page](web-manager/src/app/fleet/page.tsx) reads the scoped [live-delivery API](web-manager/src/app/api/deliveries/live/route.ts). [Customer tracking](web-client/frontend/orders/components/LiveDeliveryPosition.tsx) polls the Customer-owned order position. The [road adapter](packages/location/road-routing.mjs) keeps checkout distance and route geometry independently supported.

On-duty dispatch uses [0031](supabase/migrations/0031_dispatch_location_consent.sql), [availability settings](web-shipper/src/frontend/profile/AvailabilitySettings.tsx) and the [position API](web-shipper/src/app/api/shipper/availability/position/route.ts). The [ranking helper](packages/location/dispatch-ranking.mjs) revalidates advisory road ETA results after routing. [0032](supabase/migrations/0032_atomic_delivery_assignment.sql) serializes assignment and delivery start for both providers, with five active deliveries per shipper per store and explicit reassignment. [0033](supabase/migrations/0033_atomic_ai_promotion_approval.sql) checks live stock and expiry at approval. The isolated PG17 fixture verified these migrations on all three physical layouts. [The model probe](tests/e2e/ai-live-model-probe.mjs) requires explicit authorization and uses one synthetic FAQ without portal or database writes.

The [AI client](packages/ai-core/ai-client.mjs) uses independent server runtime selection and an operation-specific [response contract](packages/ai-core/ai-response-contract.mjs). [Chat runtime](packages/ai-core/chat-runtime.mjs) reports effective mode and can degrade to approved FAQ retrieval. Model-assisted answers select approved FAQ text and publish its matching source ID. [FastAPI](services/ai-assist/app/main.py) serves forecast, promotion, complaint, recipe and chat operations. [Admin health](web-admin/src/app/api/ai/health/route.ts) checks platform membership, rules and data access and marks model readiness unverified. Historical AI PASS notes below belong to earlier candidates.

| Layer | Current implementation and verification |
|---|---|
| Provider selection | [backend-provider.mjs](packages/supabase-shared/src/backend-provider.mjs) reads the trusted Control Plane snapshot on hosted Vercel demo requests; local fixed launchers select `GREENPLUS_DOCKER=false` for Supabase Online and `true` for Canonical. [Hosted setup](control-plane/HOSTED_DEMO.md). The [identity adapter](packages/supabase-shared/src/identity-db.mjs) and [Canonical HTTP adapters](packages/supabase-shared/src/canonical-client.mjs) select the data path. The lab cookie selects a lab view only. [Readiness](packages/supabase-shared/src/readiness.mjs) reports the actual provider and checks its dependencies. |
| Canonical topology | Gateway `4200`, local provisioner `4210`, optional HTTPS bridge ingress `4280`, storage gateway `8340`, optional AI `8100`, local pgAdmin `5055`. [Canonical Compose](docker/three-tier/compose.canonical.yaml) runs gateway and scoped REST services. [Full-schema Compose](docker/three-tier/compose.full-schema.yaml) runs the business PostgreSQL targets. The web-container override reaches the gateway at `http://canonical-gateway:4200` on the edge network. |
| Physical tenancy | Online uses shared schema and RLS. Canonical Basic uses the shared PG17 database and public schema with tenant scope. Pro uses a separate schema in that shared database. Enterprise uses a dedicated database with public schema. The [routing contract](docker/three-tier/canonical/contract.mjs) maps registry tier and slot to those targets. The PG17 fixture verified all three layouts through migration 0029. |
| Current dashboard capability | `GET /api/platform/infrastructure` backs `/system/infrastructure`. It reports selected-provider readiness, available container identity, project, state, health, published ports, dependencies and tenant registry/projection status. The host provisioner protects `GET /v1/infrastructure` with identity credentials and a live platform Admin session. Inventory is read-only. Authenticated browser rendering, independent service readiness/resource metrics and audited service start/stop/restart remain open. |
| New source | `packages/staff-core/{middleware.ts,portal-access.mjs,portal-access.d.mts}`, `docker-compose.canonical-web.yml`, `scripts/canonical-infrastructure.mjs`, Admin platform membership helper, infrastructure page/API/component, and explicit Catalog lab entry component. |
| Modified source | Four portal health/readiness handlers as applicable, Admin and Manager middleware entries, Admin source and store APIs, dashboard/store UI, Canonical dynamic provisioning and bridge, Docker web and dev workspace launchers, acceptance validator and focused contracts. |
| Relocated and retained | Shared staff middleware and route policy now live in `packages/staff-core`. The Admin policy path is a compatibility export. The 101 generated Manager entries still reuse Admin business implementations. Legacy port `4100` tooling is isolated under the explicit Online Catalog lab. See the [cleanup record](docs/cutover/DELETION_MANIFEST.md) for pending dependency verification. |

## Admin control plane and release evidence

| Flow | Source |
|---|---|
| Configured business provider and dependency status | Admin [Nguồn dữ liệu](web-admin/src/app/system/data-sources/page.tsx) reads the [status endpoint](web-admin/src/app/api/settings/storage-mode/route.ts). Status comes from server configuration and the selected provider's readiness probe. |
| Optional Catalog lab | The [Catalog lab](web-admin/src/app/settings/tenant-demo/page.tsx) keeps the port 4100 catalog and commerce inspectors behind explicit Online-only configuration and Admin authorization. Only its dedicated entry writes the legacy lab cookie. Product, category, order, inventory and store routes always load the business workspace. |
| Canonical web containers | [Docker web commands](scripts/docker-web.mjs) select the [Canonical override](docker-compose.canonical-web.yml) when `GREENPLUS_DOCKER=true`. Only the Canonical application gateway joins both the edge and data networks. Portal readiness reports the active provider and Docker checks reject mismatches. |
| Canonical infrastructure | Admin [Hạ tầng Docker](web-admin/src/app/system/infrastructure/page.tsx) reads the [platform endpoint](web-admin/src/app/api/platform/infrastructure/route.ts). The authenticated [host provisioner](scripts/canonical-provision-service.mjs) returns allowlisted [Docker inventory](scripts/canonical-infrastructure.mjs) after checking the active Admin session; the endpoint returns unavailable inventory explicitly when it cannot reach the provisioner. |
| Staff route policy | [Staff core](packages/staff-core) owns the shared middleware and route policy. Admin and Manager bind distinct portal roles and cookie names through their own middleware entries. Manager route wrappers still depend on Admin business modules. |
| Platform membership | The [membership check](web-admin/backend/core/platform-membership.ts) is shared by Admin sign-in, session verification and service-role authorization. |
| Cutover | The [evidence validator](scripts/ci/cutover-evidence.mjs) requires CP01–CP12 in the [existing matrix](docs/cutover/ACCEPTANCE_MATRIX.md), with both four-container scopes recorded independently of D3/D4. |
| Cleanup | The [deletion manifest](docs/cutover/DELETION_MANIFEST.md) records verified source removals as they occur. |
| Operator walkthrough | The [control-plane demo guide](docs/cutover/CONTROL_PLANE_DEMO.md) documents local provider verification, Docker web checks, and rollback preconditions. |


## Batch 4 — current payment lifecycle / cutover artifact map (2026-12-18)

| Path | Mục đích |
|---|---|
| `packages/location/routed-checkout.mjs`, `routed-checkout.d.mts` | Validate intent, tạo payload route từ server, dùng chung hai provider |
| `packages/location/road-routing.mjs`, `shipping-fee.mjs` | Verified road distance, exact meters, fee configuration/radius |
| `supabase/migrations/0028_routed_checkout.sql` | Service-only transaction quote/selected/buy-now/full checkout, FEFO, promotion, fee, idempotency |
| `supabase/migrations/0029_online_payment_lifecycle.sql` | Online payment attempts/events, signed settlement RPCs and durable late-success refund queue; manual review migration |
| `packages/payment-gateways/` | MoMo/VNPAY adapters, HMAC signature validation and provider registry |
| `web-client/src/app/api/payments/session/` | Customer-owned payment start; amount comes from order/payment database rows |
| `web-client/src/app/api/payments/{momo,vnpay}/notify/` | Supabase Online callback/IPN; canonical Docker callbacks terminate at canonical gateway |
| `docs/cutover/PAYMENT_SANDBOX_SETUP.md` | Server-only sandbox variables, D1/D2 callback registration and release evidence still required |
| `web-client/backend/modules/shipping/shipping.service.ts` | Online RPC preflight/route/quote/commit |
| `docker/three-tier/canonical/{gateway,business}.mjs` | Scoped canonical wrapper + authenticated route/checkout |
| `tests/routed-checkout.test.mjs`, `tests/canonical-client-commerce.test.mjs` | Unit/contract fixture |
| `tests/e2e/cutover-postgres-fixture.mjs` | Isolated PG17 SQL upgrade/transaction tests (requires Docker; not verified in Batch 2) |
| `docs/cutover/ACCEPTANCE_MATRIX.md` | Current acceptance evidence ledger, authoritative for cutover |
| `docs/cutover/PROGRESS_REVIEW_20261218_BATCH2.md` | Code/requirement review and remaining work |
| `docs/cutover/PATCH_README_20261218_BATCH2.md`, `PATCH_MANIFEST_20261218_BATCH2.json` | Apply/verify changed files against newest source ZIP |
| `docs/cutover/PATCH_README_20261218_BATCH3.md` | Batch 3: Manager free-shipping threshold setting and verified UI contract |

Các trạng thái runtime ở phần lịch sử phía dưới không phải PASS của Batch 2.


> Cập nhật theo trạng thái mã nguồn và kết quả kiểm chứng thực tế ngày **2026-12-17** (Dual-Backend Cutover V2.0). Tài liệu này mô tả chính xác thành phần **hiện hành**, **tùy chọn**, **bị chặn bên ngoài (`BLOCKED`)**, và **di sản/lịch sử (`legacy`)** — không chứa mật khẩu, JWT hay khóa bí mật.

---

## Current candidate — 2026-12-18

[Acceptance matrix](docs/cutover/ACCEPTANCE_MATRIX.md) and [active checkpoint](CUTOVER_PROGRESS.md) hold current verification. The PASS labels in the older sections describe the historical 17 December candidate.

| Flow | Current implementation and evidence |
|---|---|
| Authoritative road shipping | Client [quote route](web-client/src/app/api/shipping/quote/route.ts), selected-cart and buy-now call [Online shipping service](web-client/backend/modules/shipping/shipping.service.ts) or the [canonical gateway](docker/three-tier/canonical/gateway.mjs). Both use [routed fee](packages/location/shipping-fee.mjs) and the [OSRM adapter](packages/location/road-routing.mjs). Missing routing config and provider failure stop the checkout before its order RPC. |
| Routing configuration | Set server-only `GREENPLUS_ROAD_ROUTING_URL` on the Online Client runtime (D1/D3) and in the canonical gateway Compose environment (D2/D4). Use an approved HTTPS OSRM-compatible endpoint serving the delivery area. Local HTTP loopback is supported for local fixtures and installations. The canonical gateway image must contain the adapter once its authorized maintenance window allows an image update. |
| Release parity | `npm run cutover:check` validates the current matrix via [parity audit](scripts/ci/three-tier-parity-audit.mjs) and [evidence validator](scripts/ci/cutover-evidence.mjs); use `npm run cutover:check -- --json` for full diagnostics. [Production Verify](.github/workflows/deploy-prod.yml) runs the same gate against the CI-verified source. |

## Delta 2026-12-18 — thay đổi trên snapshot 17/12

Các mục lịch sử bên dưới giữ nguyên định nghĩa kiến trúc/ports. Bản đồ bổ sung (đã kiểm tra đường dẫn thực):

| Chức năng | Entry point / transport / data |
|---|---|
| Shipping quote | [route.ts](web-client/src/app/api/shipping/quote/route.ts) → Online shipping service hoặc canonical action `shipping-quote` → [gateway.mjs](docker/three-tier/canonical/gateway.mjs) → owned identity address + tenant shipping RPC. |
| Hủy đơn | [Client cancel route](web-client/src/app/api/orders/%5BorderId%5D/cancel/route.ts) → scoped business RPC hoặc Online OrderRepository → [migration 0027](supabase/migrations/0027_atomic_order_cancellation.sql) (orders + payments + inventory transaction). Admin status dùng cùng RPC. |
| Lịch sử thanh toán và ghi chú | [payment route](web-client/src/app/api/payments/route.ts), [order route](web-client/src/app/api/orders/%5BorderId%5D/route.ts) → [business.mjs](docker/three-tier/canonical/business.mjs), owner/store claims. |
| Migration | [manifest](docker/three-tier/full-schema/manifest.json) và [pinned lock](scripts/ci/supabase-migrations.lock.json): 27 migration, 54 bảng; [dynamic upgrade](scripts/three-tier-canonical-dynamic.mjs) chỉ thêm verified prefix, require suspension; [identity upgrade](scripts/three-tier-canonical-identity.mjs). |
| Dev/cache | [dev-cache.mjs](scripts/dev-cache.mjs), [dev-prewarm.mjs](scripts/dev-prewarm.mjs), [docker-dev.mjs](scripts/docker-dev.mjs); .greenplus/cache metadata, .next/dev/cache compiler files, BuildKit Next cache mounts. |
| Verification | [Historical patch checkpoint](CUTOVER_PROGRESS.md): 36 focused test files, 210 pass and 5 static checks. The README named in that checkpoint is absent from this worktree. |

---

## 1. Tổng quan Kiến trúc Dual-Backend & Cấu trúc Thư mục Repository

GreenPlus V2.0 vận hành đồng thời **2 backend nghiệp vụ độc lập** từ cùng một mã nguồn 3 portal (`web-admin`, `web-client`, `web-shipper`), điều khiển ở tầng server bởi `GREENPLUS_DOCKER` thông qua `selectBackend()` trong [backend-provider.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/packages/supabase-shared/src/backend-provider.mjs):

- **`GREENPLUS_DOCKER=false` (`supabase-online`)**: Shared DB / Shared Schema trên Supabase Online. Bảo toàn auth/RLS/Storage/Realtime nguyên bản. Không phụ thuộc Docker local cho nghiệp vụ lõi.
- **`GREENPLUS_DOCKER=true` (`docker-multitenant`)**: Canonical PostgreSQL 17 Three-tier + Canonical Gateway `:4200` + Canonical Provision Orchestrator `127.0.0.1:4210` + SeaweedFS/Storage Gateway `:8340` + Realtime transactional outbox SSE + AI Assist `:8100`.
- **Nguyên tắc cô lập (Fail-closed, No Silent Fallback)**: Hai backend có tập dữ liệu **tách biệt hoàn toàn**. `assertSupabaseOnlineBackend()` chặn mọi truy cập Online khi `GREENPLUS_DOCKER=true`. Không tự động đồng bộ/trộn dữ liệu; chỉ hỗ trợ export/backup tường minh qua [three-tier-canonical-source-export.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/scripts/three-tier-canonical-source-export.mjs) và [three-tier-canonical-backup.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/scripts/three-tier-canonical-backup.mjs).

### Cấu trúc thư mục chính

| Thư mục / Tệp gốc | Vai trò hiện hành | Trạng thái |
|---|---|---|
| [web-manager/](web-manager/package.json) | Manager/Employee (`:3001`, Docker `:3101`) | Active |
| [web-admin/](web-admin/package.json) | Cổng quản trị (`:3000`, Docker packaged `:3100`): quản lý cửa hàng/tier, người dùng, vai trò/RBAC, sản phẩm, kho/lô/NCC, đơn hàng, giao hàng, AI, báo cáo | Active |
| [web-client/](web-client/package.json) | Cổng khách hàng (`:3003`, Docker packaged `:3103`): duyệt cửa hàng/danh mục/sản phẩm, giỏ hàng, `checkout-selected`, `buy-now`, theo dõi đơn, địa chỉ, AI/hỗ trợ | Active |
| [web-shipper/](web-shipper/package.json) | Cổng giao hàng (`:3002`, Docker packaged `:3102`): danh sách đơn được giao, chuyển trạng thái `assigned -> picked_up -> delivering -> delivered`, bản đồ, AI/hỗ trợ | Active |
| [packages/supabase-shared/](file:///f:/2026-2027/GreenPlus/GreenPlus/packages/supabase-shared/package.json) | Tầng trừu tượng backend: `backend-provider.mjs`, `canonical-client.mjs`, `canonical-request.mjs`, `canonical-catalog.mjs`, `canonical-sse.mjs`, `identity-db.mjs`, `storage-provider.mjs`, `readiness.mjs`, `business-api.mjs` | Active |
| [packages/tenant-routing/](file:///f:/2026-2027/GreenPlus/GreenPlus/packages/tenant-routing/package.json) | Định tuyến tenant (`index.mjs`), `tenant-schema.mjs`, `postgrest-adapter.mjs`, `registry.mjs` | Active |
| [packages/ai-core/](file:///f:/2026-2027/GreenPlus/GreenPlus/packages/ai-core/README.md) | Policy AI (`policy.mjs`), `ai-client.mjs`, `chat-server.mjs`, `guest-chat.mjs`, `chat-runtime.mjs`, `order-insights.mjs`, `support-server.mjs`, `serverless-ai.mjs` | Active |
| [packages/location/](file:///f:/2026-2027/GreenPlus/GreenPlus/packages/location/index.mjs) | Kiểm định địa chỉ/tọa độ Việt Nam & geocoder (Nominatim/Photon) + `shipping-fee.mjs` | Active |
| [packages/support-ui/](file:///f:/2026-2027/GreenPlus/GreenPlus/packages/support-ui/LiveSupportView.tsx) | Thành phần UI dùng chung (Live Support, Account Security, Theme) | Active |
| [services/ai-assist/](file:///f:/2026-2027/GreenPlus/GreenPlus/services/ai-assist/app/main.py) | FastAPI AI microservice (`:8100`): Ridge demand forecast, promotion rules, recipe/complaint/RAG chat | Active (Docker Services) |
| [services/storage-gateway/](file:///f:/2026-2027/GreenPlus/GreenPlus/services/storage-gateway/server.mjs) | HTTP media gateway (`:8340`) bọc SeaweedFS S3 (`:8333`) với signed upload, Range `206`, `DELETE /v1/objects/...`, CORS allowlist | Active (Docker Services) |
| [docker/three-tier/canonical/](file:///f:/2026-2027/GreenPlus/GreenPlus/docker/three-tier/canonical/gateway.mjs) | Canonical Gateway (`:4200`), SQL & RLS (`sql.mjs`, `identity.mjs`, `business.mjs`, `portal.mjs`, `realtime.mjs`, `contract.mjs`) | Active (Canonical) |
| [docker/three-tier/](file:///f:/2026-2027/GreenPlus/GreenPlus/docker/three-tier/compose.yaml) | Compose definitions (`compose.canonical.yaml`, `compose.full-schema.yaml`, `compose.storage.yaml`, `compose.db-admin.yaml`), mẫu D4 bridge (`cloudflared-bridge.example.yml`, `remote-bridge.example.env`), `demo-credentials.json` | Active + Mẫu D4 |
| [scripts/](file:///f:/2026-2027/GreenPlus/GreenPlus/scripts/docker-dev.mjs) | Launcher (`docker-dev.mjs`), Provision Orchestrator (`canonical-provision-service.mjs`), D4 Bridge (`canonical-remote-bridge.mjs`), dynamic tenant (`three-tier-canonical-dynamic.mjs`), backup/export, Vercel deployment check (`ci/check-vercel-deployments.mjs`) | Active |
| [supabase/migrations/](file:///f:/2026-2027/GreenPlus/GreenPlus/supabase/migrations/0011_sync_manager_assignment.sql) | Schema migrations chuẩn dùng cho Supabase Online và full-schema Docker | Active |
| [tests/](file:///f:/2026-2027/GreenPlus/GreenPlus/tests/canonical-tier-and-bridge.test.mjs) | Unit/contract tests (`*.test.mjs`) và E2E probes (`tests/e2e/admin-docker-probe.mjs`, `tests/e2e/docker-full-cutover.spec.ts`) | Active |
| Legacy gateway (`:4100`) & `docker-compose.yml` (`web-*` `:3100-:3102`) | Gateway thế hệ cũ `:4100` (stopped/unhealthy) và packaged web compose; không dùng cho dev canonical `:4200` | Legacy / Optional |

---

## 2. Bản đồ Luồng Tính năng tới Mã nguồn (Feature-to-Code Map)

| Nghiệp vụ | Portal / UI | API Route | Service / Helper / Transport | DB / Storage / AI Đích | Bằng chứng kiểm thử |
|---|---|---|---|---|---|
| **Auth & Session (Admin / Manager / Employee)** | [Admin Login](file:///f:/2026-2027/GreenPlus/GreenPlus/web-admin/src/app/login/page.tsx), [PageGuard](file:///f:/2026-2027/GreenPlus/GreenPlus/web-admin/frontend/shared/PageGuard.tsx) | `POST /api/auth/sign-in`, `GET /api/auth/session`, `GET /api/permissions/me` | `portalActor` ([manager-scope.ts](file:///f:/2026-2027/GreenPlus/GreenPlus/web-admin/backend/core/manager-scope.ts)), `controlPlaneDb()` ([identity-db.ts](file:///f:/2026-2027/GreenPlus/GreenPlus/web-admin/backend/core/identity-db.ts)), `canonicalActor` ([identity.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/docker/three-tier/canonical/identity.mjs)) | Docker: `gp_control.users`, `gp_sessions`, `roles`, `role_permissions`, `platform_admins` \| Online: Supabase Auth + `public.users` | PASS (`admin-docker-probe.mjs`, Playwright form login) |
| **Store & Tier Management (`/settings/stores`)** | [stores/page.tsx](file:///f:/2026-2027/GreenPlus/GreenPlus/web-admin/src/app/settings/stores/page.tsx), [StoreManagement.tsx](file:///f:/2026-2027/GreenPlus/GreenPlus/web-admin/frontend/settings/StoreManagement.tsx) | `GET/POST /api/stores`, `PUT/PATCH/DELETE /api/stores/[storeId]`, `POST /api/stores/[storeId]/provision` | [store-tenancy.service.ts](file:///f:/2026-2027/GreenPlus/GreenPlus/web-admin/backend/modules/stores/store-tenancy.service.ts), [store-tenancy.pure.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/web-admin/backend/modules/stores/store-tenancy.pure.mjs), [canonical-control-sync.ts](file:///f:/2026-2027/GreenPlus/GreenPlus/web-admin/backend/core/canonical-control-sync.ts), [canonical-provision-service.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/scripts/canonical-provision-service.mjs) | Gateway `GET /v1/control/tenants`, `POST /v1/control/sync`, Orchestrator `:4210/v1/provision`, `canonical_catalog.tenant_registry`, `gp_control.gp_admin_delete_store`, DB/Schema vật lý theo tier | PASS (Docker 3-tier CRUD, A16 reconcile, Playwright Admin + Pro Manager deny); Online Read PASS / Mutation NOT TESTED |
| **Users / Roles / Projection Sync** | Web Admin Users & Roles UI | `GET/POST /api/users`, `GET/POST/DELETE /api/roles`, `GET /api/roles/permissions` | `syncCanonicalControl()`, `gp_canonical_sync_projection(p_data)` ([business.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/docker/three-tier/canonical/business.mjs)) | `gp_control.{users,roles,store_members}` -> projection vào từng tenant `<schema>.{roles,users,stores,store_settings,store_members}` | PASS (`admin-docker-probe.mjs`, role create/delete, A16 projection) |
| **Products & Categories (Catalog)** | Web Admin Products/Categories & Client Catalog | Admin `GET/POST /api/products`, `PUT/PATCH /api/products/[productId]`, `/api/categories*`; Client `GET /api/products`, `/api/categories` | [canonical-catalog.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/packages/supabase-shared/src/canonical-catalog.mjs), `createCanonicalPortalFetch` (`portal: 'admin'`) | Docker: `<tenant>.products`, `<tenant>.categories` (soft-deactivate via `PATCH`, chặn `DELETE` trả `503`) \| Online: `public.products`, `categories` | PASS (Docker Admin CRUD + Client read; Online Client read `95` products / `19` categories) |
| **Inventory / Batches / Suppliers / Prices / Reports** | Web Admin Operations | `GET /api/inventory`, `/api/batches`, `/api/suppliers`, `/api/prices`, `/api/platform/dashboard`, `/api/reports/financial`, `/api/settings/shipping` | `createCanonicalPortalFetch` -> Gateway `/v1/portal/tenants/:id/rest/v1/...` -> [portal.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/docker/three-tier/canonical/portal.mjs) | Tenant schema tables + `gp_canonical_*` RLS | PASS (Docker `200` trên tất cả endpoint đọc; Online chưa test ghi) |
| **Client Cart, `checkout-selected`, `buy-now`** | Web Client Store/Cart/Checkout | `GET/POST /api/cart`, `POST /api/orders/checkout-selected`, `POST /api/orders/buy-now`, `GET /api/account/addresses` | `canonicalAction(request, "client", storeId)` -> Gateway `/v1/app/client/...` -> `gp_canonical_checkout`, `shippingQuote` | Docker: `<tenant>.{carts,cart_items,orders,order_items,payments}` + `gp_control.gp_customer_addresses` \| Online: Supabase RPC `checkout_*` | PASS (Docker `201` cho cả `checkout-selected` & `buy-now`; contract giữ item chưa chọn) |
| **Admin Orders -> Shipper Delivery -> Client** | Web Admin Orders/Deliveries & Web Shipper | Admin `PATCH /api/orders/[orderId]`, `POST /api/deliveries`; Shipper `GET /api/shipper/deliveries`, `PATCH /api/shipper/deliveries/[orderId]/status`; Client `GET /api/orders/[orderId]` | [canonical-delivery-api.ts](file:///f:/2026-2027/GreenPlus/GreenPlus/web-admin/backend/modules/delivery-tracking/canonical-delivery-api.ts), [shipper-deliveries.ts](file:///f:/2026-2027/GreenPlus/GreenPlus/web-shipper/src/server/shipper-deliveries.ts) | `<tenant>.{orders,deliveries}` (`pending -> confirmed -> preparing -> delivering`, Shipper `assigned -> picked_up -> delivering -> delivered` -> `completed`) | PASS (End-to-end DB `completed\|delivered\|true`, cross-tenant Shipper deny `409`) |
| **Media & Storage** | Upload ảnh sản phẩm/danh mục/bài viết | `POST /api/storage/signed-upload` | [storage-provider.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/packages/supabase-shared/src/storage-provider.mjs) -> [server.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/services/storage-gateway/server.mjs) -> SeaweedFS `:8333` | Docker: SeaweedFS buckets (`gp-product-images`,...) via `:8340` \| Online: Supabase Storage | PASS (Signed upload `200`, `PUT 201`, `GET 200`, `Range 206`, `DELETE -> 404`, traversal `400`) |
| **Location / Geocoding** | Chọn địa chỉ cửa hàng / khách hàng | `GET /api/location?action=search\|reverse` | [packages/location/index.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/packages/location/index.mjs) | Nominatim / Photon OSM APIs (giới hạn tọa độ Việt Nam) | PASS (`action=search` `200` qua Photon; `reverse` cần tọa độ cấp đường VN hợp lệ) |
| **Realtime Activity Stream** | Admin Live Activity | `GET /api/activity/stream` | [canonical-sse.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/packages/supabase-shared/src/canonical-sse.mjs), [realtime.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/docker/three-tier/canonical/realtime.mjs) | Docker: `<tenant>.gp_canonical_outbox` + `gp_canonical_events` (`xid8` cursor) \| Online: Supabase Realtime | PASS (`200 text/event-stream`, nhận real `event: activity` khi ghi category, chặn cross-store `403`) |
| **AI Assist & Support** | Admin AI/Support, Client Guest/Auth Chat & Recipes, Shipper Chat | `/api/ai/{chat,guest-chat,recipes,forecast,promotions,dashboard,alerts,suggestions,knowledge}`, `/api/support/{threads,inquiries}` | [ai-client.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/packages/ai-core/ai-client.mjs), [chat-server.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/packages/ai-core/chat-server.mjs), [portal.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/docker/three-tier/canonical/portal.mjs), [gateway.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/docker/three-tier/canonical/gateway.mjs) | FastAPI `:8100` + `<tenant>.{ai_conversations,ai_messages,ai_knowledge,support_threads,support_inquiries}` (gateway ánh xạ `portal='client'` -> DB role `'customer'`) | PASS (`:8100` cả 5 endpoint `200`, Client/Admin/Shipper chat `200`, Forecast Manager `200` / Admin `403`, Inquiry `201`, offline AI -> `AiUnavailableError:503`) |

---

## 3. Kiến trúc & Luồng Dữ liệu D1–D4 (Mermaid Diagrams)

```mermaid
flowchart LR
  subgraph D1["D1: Local Dev + Supabase Online (PASS)"]
    B1["Browser (localhost:3000/3001/3002)"] --> P1["Local Next.js Portals (GREENPLUS_DOCKER=false)"]
    P1 -->|"Supabase JS SDK"| SB1["Supabase Online (Shared DB / Shared Schema / Storage / Realtime)"]
  end

  subgraph D2["D2: Local Dev + Canonical Docker 3-Tier (PASS)"]
    B2["Browser (localhost:3000/3001/3002)"] --> P2["Local Next.js Portals (GREENPLUS_DOCKER=true)"]
    P2 -->|"/v1/portal, /v1/app, /v1/identity, /v1/control"| GW["Canonical Gateway (:4200)"]
    P2 -->|"/v1/provision"| OR["Provision Orchestrator (127.0.0.1:4210)"]
    P2 -->|"/v1/sign, /v1/objects"| SG["Storage Gateway (:8340)"]
    B2 -->|"Signed PUT / Public GET"| SG
    P2 -->|"/v1/chat, /v1/forecast..."| AI["AI Assist FastAPI (:8100)"]
    GW --> CAT["catalog-db (PG16: canonical_catalog)"]
    GW --> SH["full-shared-db (PG17: gp_control + public + pro_*)"]
    GW --> EN["Enterprise DBs (PG17: enterprise_a/b + dynamic)"]
    SG --> SW["SeaweedFS S3 (:8333)"]
  end
```

```mermaid
flowchart LR
  subgraph D3["D3: Vercel Hosted + Supabase Online (Live Probe BLOCKED: Vercel SSO Protection)"]
    B3["Browser"] --> V3["Vercel Portals (greenplus-admin/client/shipper.vercel.app)"]
    V3 -->|"Server-side Supabase SDK"| SB3["Supabase Online (Độc lập với Docker local)"]
  end

  subgraph D4["D4: Vercel Hosted + Local Docker via Bridge (Local Bridge :4280 PASS / Live Hosted BLOCKED)"]
    B4["Browser"] --> V4["Vercel Preview / Deployment (GREENPLUS_DOCKER=true)"]
    V4 -.->|"BLOCKED: Chưa có tunnel HTTPS / cloudflared đang chạy"| TUN["Outbound HTTPS Tunnel (Cloudflare Tunnel + Access)"]
    TUN --> BR["Local Bridge 127.0.0.1:4280 (x-greenplus-bridge-token + Strict Allowlist)"]
    BR -->|"/gateway/v1/{identity,portal,app,public,control}/*"| GW4["Canonical Gateway (:4200)"]
    BR -->|"/orchestrator/v1/provision"| OR4["Provision Orchestrator (:4210)"]
    BR -->|"/storage/v1/{public,signed,objects,sign}/*"| SG4["Storage Gateway (:8340)"]
    BR -->|"/ai/health & /ai/v1/{forecast,promotion,chat,recipes,complaints}"| AI4["AI Assist (:8100)"]
  end
```

> **Ghi chú D3/D4**: Trạng thái `READY` của 3 project trên Vercel (`greenplus-admin.vercel.app`, `greenplus-client.vercel.app`, `greenplus-shipper.vercel.app`) đã được xác nhận qua Vercel API, nhưng cả 3 đều đang bật `ssoProtection` (`all_except_custom_domains`, không có `protectionBypass`) và máy local chưa cài `cloudflared` / `vercel` CLI -> kiểm thử HTTPS live từ môi trường hosted thực tế đang ở trạng thái **`BLOCKED`**. Bridge local `127.0.0.1:4280` đã được chạy kiểm thử trực tiếp và xác nhận allowlist/auth hoạt động đúng.

---

## 4. Danh mục Tenant, Mô hình Dữ liệu & Đồng bộ Control-Plane

### 4.1. Bảng ánh xạ Tenant hiện hữu (đã đối chiếu SQL & Gateway thực tế)

| Store ID | Tên hiển thị | Gói UI (`DB enum`) | Slot / Schema / DB vật lý | Container đang phục vụ | Trạng thái Catalog & Projection | Ghi chú |
|---|---|---|---|---|---|---|
| `2cf857bf-04bb-40fb-9547-5697cf72ddae` | GreenPlus Demo 2cf857bf | **Basic** (`regular`) | `shared` / `public` / `greenplus_full_shared` | `greenplus-three-tier-full-shared-db-1` (PG 17.11) + `canonical-shared-rest-1` | `ACTIVE` / `healthy` | Demo chuẩn cho mọi luồng Order/Shipper/SSE/Storage |
| `3e2e0707-b339-4433-bc75-f93bb963508e` | GreenPlus Synthetic Store A16 | **Basic** (`regular`) | `shared` / `public` / `greenplus_full_shared` | `greenplus-three-tier-full-shared-db-1` + `canonical-shared-rest-1` | `ACTIVE` / `healthy` (đã reconcile!) | Trước đó thiếu bản ghi trong `public.stores` (`sync_mismatch`); đã reconcile thành công qua `POST /api/stores/3e2e0707.../provision` |
| `c33ea2dc-aa3c-471e-bc22-1c8f668b06f3` | GreenPlus Demo c33ea2dc | **Pro** (`pro`) | `pro_c33ea2dcaa3c471ebc221c8f668b06f3` / `greenplus_full_shared` | `full-shared-db-1` + `gp-canonical-rest-pro-c33ea2dcaa3c471ebc221c8f668b06f3` | `ACTIVE` / `healthy` | Cấp phát động (Separate Schema trong shared PG17) |
| `92552297-27fe-4ec6-b06d-d3970472bd18` | GreenPlus Demo 92552297 | **Enterprise** (`enterprise`) | `enterprise_9255229727fe4ec6b06dd3970472bd18` / `public` / `greenplus_tenant` | `gp-canonical-db-enterprise-9255229727fe4ec6b06dd3970472bd18` (PG 17.11) + `gp-canonical-rest-enterprise-9255...` | `ACTIVE` / `healthy` | Cấp phát động (Database + PG17 Container + PostgREST riêng) |
| *(Chưa gán)* `pro_a`, `pro_b` | Slot cố định Pro A / B | **Pro** (Fixed Spare) | `pro_a`, `pro_b` / `greenplus_full_shared` | `full-shared-db-1` + `canonical-shared-rest-1` | Spare (0 stores) | Hiển thị riêng ở mục Platform Admin, không tạo dòng cửa hàng giả |
| *(Chưa gán)* `enterprise_a`, `enterprise_b` | Slot cố định Enterprise A / B | **Enterprise** (Fixed Spare) | `public` / `greenplus_full_enterprise_{a,b}` | `full-enterprise-{a,b}-db-1` (PG 17.11) + `canonical-enterprise-{a,b}-rest-1` | Spare (0 stores) | Tách riêng cho Platform Admin; 0 rows trong `stores` |
| `682da0cc-1a4d-43b7-ab81-88d06b84ef8e` | *(Smoke fixture đã xóa khỏi `gp_control`)* | **Pro** (`pro`) | `pro_682da0cc1a4d43b7ab8188d06b84ef8e` | `full-shared-db-1` | `SUSPENDED` (Orphaned smoke test) | Kiểm chứng xóa an toàn: giữ schema Pro ở trạng thái `SUSPENDED`, không drop dữ liệu |
| `22bbb47a-40ea-46b1-898a-99a81aba3035` | *(Smoke fixture đã xóa khỏi `gp_control`)* | **Enterprise** (`enterprise`) | `enterprise_22bbb47a40ea46b1898a99a81aba3035` | Container `gp-canonical-db-enterprise-22bbb47a...` (stopped, volume intact) | `SUSPENDED` (Orphaned smoke test) | Kiểm chứng cấp phát + xóa an toàn: container đã dừng, volume nguyên vẹn |

### 4.2. Cơ chế Đồng bộ Control-Plane & Xử lý lỗi đã sửa

1. **Khác biệt `role_id` giữa `gp_control.roles` và Tenant `roles`**: `gp_canonical_sync_projection(p_data)` ([business.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/docker/three-tier/canonical/business.mjs)) đã được sửa để đối chiếu theo `role_id` hoặc `lower(btrim(role_name))` trước khi `INSERT`, tránh lỗi `23505` (`roles_role_name_key`), đồng thời nhận đồng thời `manager_role`, `manager_user`, `store_settings` và `store_members`.
2. **Bảo toàn `PROVISIONED` & `pro`/`enterprise` khi `/v1/control/sync`**: `gp_catalog_sync_store` ([sql.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/docker/three-tier/canonical/sql.mjs)) chỉ tự đăng ký mới khi `p_tier = 'regular'`, không ghi đè `PROVISIONED`, chuyển `pro`/`enterprise` sang `SUSPENDED` khi xóa, và luôn phát `NOTIFY pgrst, 'reload schema'`.
3. **Xóa cửa hàng an toàn trong Docker (`gp_admin_delete_store`)**: [identity.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/docker/three-tier/canonical/identity.mjs) bổ sung RPC `SECURITY DEFINER` `gp_control.gp_admin_delete_store(uuid)` — chặn nếu còn nhân sự (không phải manager) gắn `store_id`, tự trả `users.store_id` của manager về store active khác (hoặc `NULL`), tách `audit_logs.store_id = NULL`, dọn `store_members`/`store_settings`/`gp_guest_quota`, rồi xóa `gp_control.stores`. Route `DELETE /api/stores/[storeId]` còn kiểm tra số đơn hàng trong tenant trước khi gọi RPC.
4. **Sửa đổi gói (Tier Edit vs Migration)**: Khi chỉnh sửa cửa hàng (`PUT /api/stores/[storeId]`), trường `tier` là **read-only** và trả `400` nếu cố gửi `tier`/`slot`/`schema`/`database`. Việc nâng/hạ gói giữa Basic <-> Pro <-> Enterprise đòi hỏi quy trình dump/restore và cắt luồng dữ liệu riêng, không cho phép đổi enum trực tiếp.
5. **Chênh lệch phiên bản `catalog-db` (PG 16.15 vs PG 17.11)**: `greenplus-three-tier-catalog-db-1` đang dùng `postgres:16-alpine` trong khi toàn bộ data plane dùng `postgres:17-alpine`. Không đổi image trực tiếp trên cùng PGDATA volume; khi nâng cấp, thực hiện `pg_dump -U postgres -d greenplus_catalog -Fc` -> tạo volume PG17 mới -> `pg_restore` -> kiểm tra `canonical_catalog.tenant_registry`.

---

## 5. Bản đồ Runtime, Container & Cổng (Port Map)

| Thành phần | Compose / Script | Image / Runtime | Bind Host / Nội bộ | Healthcheck / Probe | Trạng thái |
|---|---|---|---|---|---|
| `web-admin` | [package.json](file:///f:/2026-2027/GreenPlus/GreenPlus/package.json) (`dev`, `admin`) | Next.js 16 (Node) | `127.0.0.1:3000` (Docker build `:3100`) | `GET /api/health`, `GET /api/ready` | Active (Dev) |
| `web-shipper` | [package.json](file:///f:/2026-2027/GreenPlus/GreenPlus/package.json) (`dev`, `shipper`) | Next.js 16 (Node) | `127.0.0.1:3001` (Docker build `:3101`) | `GET /api/health`, `GET /api/ready` | Active (Dev) |
| `web-client` | [package.json](file:///f:/2026-2027/GreenPlus/GreenPlus/package.json) (`dev`, `client`) | Next.js 16 (Node) | `127.0.0.1:3002` (Docker build `:3102`) | `GET /api/health`, `GET /api/ready` | Active (Dev) |
| Canonical Gateway | [compose.canonical.yaml](file:///f:/2026-2027/GreenPlus/GreenPlus/docker/three-tier/compose.canonical.yaml) | `greenplus-three-tier-canonical-gateway` | `127.0.0.1:4200` | `GET /health`, `GET /ready` | Active |
| Provision Orchestrator | [canonical-provision-service.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/scripts/canonical-provision-service.mjs) | Node HTTP (`docker-dev.mjs` tự chạy khi Docker mode) | `127.0.0.1:4210` | `GET /health` | Active (Docker mode) |
| D4 Remote Bridge | [canonical-remote-bridge.mjs](file:///f:/2026-2027/GreenPlus/GreenPlus/scripts/canonical-remote-bridge.mjs) | Node HTTP (`npm run docker:bridge`) | `127.0.0.1:4280` | `GET /health`, `/gateway/health` | Ready (Chưa nối tunnel công cộng) |
| Canonical Catalog / Shared / Enterprise DBs | [compose.full-schema.yaml](file:///f:/2026-2027/GreenPlus/GreenPlus/docker/three-tier/compose.full-schema.yaml) + Dynamic | `postgres:16-alpine` (catalog) & `postgres:17-alpine` (data) | Nội bộ `canonical-plane` (KHÔNG mở port DB ra Internet) | `pg_isready` | Active |
| PostgREST Scopes | [compose.canonical.yaml](file:///f:/2026-2027/GreenPlus/GreenPlus/docker/three-tier/compose.canonical.yaml) + Dynamic | `postgrest/postgrest:v12.2.8` | Nội bộ `:3000` trên `canonical-plane` | Internal HTTP | Active |
| SeaweedFS S3 & Storage Gateway | [compose.storage.yaml](file:///f:/2026-2027/GreenPlus/GreenPlus/docker/three-tier/compose.storage.yaml) | `chrislusf/seaweedfs:4.55` + `storage-gateway` | `127.0.0.1:8333` (S3 nội bộ), `127.0.0.1:8340` (HTTP Gateway) | `GET :8340/health`, `/ready` | Active |
| AI Assist | [docker-compose.ai.yml](file:///f:/2026-2027/GreenPlus/GreenPlus/docker-compose.ai.yml) | `greenplus/ai-assist:local` (FastAPI) | `127.0.0.1:8100` (nội bộ `ai-assist:8100`) | `GET :8100/health` | Active |
| pgAdmin (`db-admin`) | [compose.db-admin.yaml](file:///f:/2026-2027/GreenPlus/GreenPlus/docker/three-tier/compose.db-admin.yaml) | `dpage/pgadmin4:9.17` | `127.0.0.1:5055` | Profile `db-admin` | Optional |
| Supabase Studio Local | Group `greenplus-supabase-local` | Supabase CLI stack | `127.0.0.1:54323` | Observability only | Optional (Không phải backend nghiệp vụ) |
| Legacy Three-Tier Gateway | [compose.yaml](file:///f:/2026-2027/GreenPlus/GreenPlus/docker/three-tier/compose.yaml) | `greenplus-three-tier-gateway` | `:4100` | Stopped / Legacy | Legacy (Không dùng) |

---

## 6. Cấu hình Môi trường & Sổ tay Vận hành (Runbook)

### 6.1. Biến môi trường chính (không bao giờ commit hay đưa lên `NEXT_PUBLIC_*` đối với secret)

| Nhóm / Tên biến | Phạm vi | D1 (Local Online) | D2 (Local Docker) | D3 (Vercel Online) | D4 (Vercel + Docker Bridge) | Ghi chú |
|---|---|---|---|---|---|---|
| `GREENPLUS_DOCKER` | Server (`true`/`false`) | `false` | `true` | `false` | `true` | Cổng công tắc chọn backend tại runtime |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Portal env (root .env, Vercel) | Bắt buộc | Vẫn giữ (chặn sử dụng dữ liệu bởi `assertSupabaseOnlineBackend`) | Bắt buộc | Giữ cấu hình nếu cần, bị chặn truy cập business | Không dùng chung dữ liệu giữa hai chế độ |
| `GREENPLUS_CANONICAL_GATEWAY_URL`, `GREENPLUS_CANONICAL_GATEWAY_KEY`, `GREENPLUS_CANONICAL_IDENTITY_KEY` | Server-only (root .env, `docker/three-tier/.env`, Vercel Server Env) | Không dùng | Tự bơm bởi `docker-dev.mjs` (`http://127.0.0.1:4200`) | Không dùng | Bắt buộc HTTPS trỏ `<tunnel>/gateway` | Vercel D4 cấm URL loopback/HTTP (`canonicalGatewayBase` fail-closed) |
| `GREENPLUS_BRIDGE_TOKEN` | Server-only (D4 Bridge & Vercel Server Env) | Không dùng | Không dùng | Không dùng | Bắt buộc (64-char hex, header `x-greenplus-bridge-token`) | Khớp giữa `docker/three-tier/remote-bridge.example.env` và Vercel D4 |
| `GREENPLUS_PROVISIONER_URL` | Web Admin server-only | Không dùng | Mặc định `http://127.0.0.1:4210/v1/provision` | Không dùng | Bắt buộc HTTPS `<tunnel>/orchestrator/v1/provision` | Tạo Pro/Enterprise qua Orchestrator |
| `GREENPLUS_STORAGE_INTERNAL_URL`, `GREENPLUS_STORAGE_PUBLIC_ORIGIN`, `GREENPLUS_STORAGE_HTTP_KEY`, `GREENPLUS_STORAGE_ALLOWED_ORIGINS` | Server (`_KEY`, `_INTERNAL_URL`), Browser-safe (`_PUBLIC_ORIGIN`) | Không dùng | Bơm tự động (`127.0.0.1:8340` / `localhost:8340`) | Không dùng | `<tunnel>/storage` (HTTPS) + `ALLOWED_ORIGINS` chứa URL Vercel | Không bao giờ gửi `_HTTP_KEY` ra trình duyệt |
| `GREENPLUS_AI_SERVICE_URL`, `GREENPLUS_AI_SERVICE_KEY` | Portal AI server-only | Tùy chọn | `http://127.0.0.1:8100` | Không cần cho core business | Bắt buộc HTTPS `<tunnel>/ai` nếu bật AI D4 | Thiếu/tắt AI trả `503 AiUnavailableError`, không làm hỏng checkout |

### 6.2. Lệnh khởi chạy & chuyển đổi chế độ (Windows PowerShell 5.1)

```powershell
# 1. Khởi chạy chế độ Docker Three-Tier (D2) — tự động khởi chạy Orchestrator :4210
$env:GREENPLUS_DOCKER = 'true'; npm run dev

# 2. Chuyển sang chế độ Supabase Online (D1) — DỪNG hẳn tiến trình trước rồi chạy mới
$env:GREENPLUS_DOCKER = 'false'; npm run dev

# 3. Khởi chạy riêng Orchestrator hoặc D4 Remote Bridge (mẫu tham khảo)
npm run docker:provisioner
npm run docker:bridge
```

### 6.3. Thiết lập & Rollback D4 (Vercel Preview -> Local Docker)

1. Chuẩn bị bí mật từ [remote-bridge.example.env](file:///f:/2026-2027/GreenPlus/GreenPlus/docker/three-tier/remote-bridge.example.env) và cấu hình tunnel tham khảo tại [cloudflared-bridge.example.yml](file:///f:/2026-2027/GreenPlus/GreenPlus/docker/three-tier/cloudflared-bridge.example.yml) (chỉ trỏ về `127.0.0.1:4280`, tuyệt đối không mở trực tiếp Postgres `:5432`, Docker socket, pgAdmin `:5055` hay `/v1/tenants/`).
2. Trên Vercel Preview tách riêng (không đụng production Online), đặt `GREENPLUS_DOCKER=true`, các URL `HTTPS` trỏ `<tunnel-domain>/{gateway,orchestrator/v1/provision,storage,ai}` và `GREENPLUS_BRIDGE_TOKEN`.
3. **Giới hạn vận hành & Fail-closed**: Máy chủ Docker local + tunnel phải luôn bật; khi máy ngủ, mất mạng hoặc tunnel sập, D4 trả lỗi rõ (`503`), **không** tự động fallback về Supabase Online. D3 (Online) không bị ảnh hưởng.
4. **Rollback về Online**: Đóng `docker:bridge` / tunnel; giữ nguyên data Docker; production Vercel Online hoàn toàn tách biệt nên không cần thao tác sửa dữ liệu.

### 6.4. Xử lý sự cố thường gặp

- **`429 Login unavailable or rate limited`**: `gp_control.gp_login_limit` giới hạn 10 lần/15 phút theo khóa hash IP+email. Trong script kiểm thử nên tái sử dụng cookie phiên thay vì đăng nhập lặp lại liên tục.
- **PostgREST `404` sau khi sửa SQL function**: Chạy `NOTIFY pgrst, 'reload schema';` trên `greenplus_catalog` hoặc `greenplus_full_shared` (đã tích hợp sẵn trong `sql.mjs` và `identity.mjs`).
- **Port `3000-3002` bị chiếm khi đổi mode**: Kiểm tra `Get-NetTCPConnection -LocalPort 3000,3001,3002,4210 -State Listen` và dừng đúng tiến trình dev cũ trước khi bật mode khác.

---

## 7. Bản đồ Dịch vụ AI (AI Service Inventory)

| Service / Container | Compose / Profile | Image / Port | Endpoint / Provider / Model | Phụ thuộc | Portal Callers | Trạng thái D1 / D2 / D3 / D4 | Bằng chứng thực tế |
|---|---|---|---|---|---|---|---|
| `greenplus-services-ai-assist-1` | [docker-compose.ai.yml](file:///f:/2026-2027/GreenPlus/GreenPlus/docker-compose.ai.yml) (`ai`) | `greenplus/ai-assist:local` (`127.0.0.1:8100 -> 8100/tcp`) | `/health`, `/v1/forecast` (`scikit-learn` `Ridge(alpha=2.0, positive=True)` `ridge-daily-v1`), `/v1/promotion`, `/v1/recipes`, `/v1/complaints`, `/v1/chat` (`AI_LLM_URL`, `AI_LLM_KEY`, `AI_LLM_MODEL`) | Không mount volume ngoài; `x-ai-service-key` bắt buộc | Admin `/api/ai/{dashboard,alerts,suggestions,knowledge,forecast,promotions,chat}`, Client `/api/ai/{guest-chat,chat,recipes}`, Shipper `/api/ai/chat`, Support `/api/support/{threads,inquiries}` | D1: `Optional` \| D2: **PASS** \| D3: `Independent` \| D4: `Bridge /ai/* ready (Hosted BLOCKED)` | Tất cả 5 endpoint `:8100` trả `200` (chặn không key `401`); Client guest/auth chat (low+high) `200`, Recipes `200`, Support Inquiry `201`; Manager Forecast `200` / Admin `403`; Shipper Chat `200`; `127.0.0.1:9` trả `AiUnavailableError:503` không làm hỏng checkout |

---

## 8. Ma trận Kiểm thử, Tương đương Tính năng & D1–D4

Chi tiết lịch sử từng batch, mã thoát và danh sách tệp sửa được lưu tại [CUTOVER_PROGRESS.md](file:///f:/2026-2027/GreenPlus/GreenPlus/CUTOVER_PROGRESS.md).

### 8.1. Lệnh kiểm thử nhẹ (Bounded Functional Checks)

```powershell
# Unit & Contract tests cốt lõi
node --experimental-strip-types --test tests/backend-provider.test.mjs tests/canonical-multitenant.test.mjs tests/canonical-swap-continuation.test.mjs tests/canonical-client-commerce.test.mjs tests/canonical-portal-tenant.test.mjs tests/canonical-tier-and-bridge.test.mjs tests/canonical-final-round.test.mjs tests/delivery-location.test.mjs

# TypeScript checks cho cả 3 portal
npm run typecheck -w web-admin; npm run typecheck -w web-client; npm run typecheck -w web-shipper

# Probe Admin RBAC / Isolation / SSE (khi Docker dev :3000 đang chạy)
node tests/e2e/admin-docker-probe.mjs admin
node tests/e2e/admin-docker-probe.mjs regular
node tests/e2e/admin-docker-probe.mjs pro
node tests/e2e/admin-docker-probe.mjs enterprise
```

### 8.2. Ma trận Trạng thái Triển khai (D1–D4)

| ID | Cấu hình | Trạng thái | Bằng chứng |
|---|---|---|---|
| **D1** | Local (`3000/3001/3002`) + `GREENPLUS_DOCKER=false` (Supabase Online) | **PASS** | Switch Online kiểm tra `/api/ready` (`200`), Client `/api/stores` (`GreenPlus A`), `/api/products` (`95`), `/api/categories` (`19`), Admin/Shipper `401` unauth, không có dữ liệu Docker và cổng `:4210` tắt |
| **D2** | Local (`3000/3001/3002`) + `GREENPLUS_DOCKER=true` (Canonical Docker) | **PASS** | Toàn bộ Store 3-tier CRUD, A16 reconcile, Admin CRUD, Client checkout + buy-now, Shipper lifecycle, Storage `:8340`, SSE `:4200`, AI `:8100` đều hoạt động trên Docker local |
| **D3** | Vercel Hosted (`greenplus-*.vercel.app`) + Supabase Online | **BLOCKED** | Vercel API xác nhận 3 project `READY`, nhưng bật `ssoProtection` (`all_except_custom_domains`, không có `protectionBypass`) -> không thể probe live không token |
| **D4** | Vercel Hosted + Remote HTTPS Bridge -> Local Docker | **BLOCKED (Hosted) / PASS (Local Bridge :4280)** | Code bridge (`canonical-remote-bridge.mjs`), guard `VERCEL=1`, mẫu tunnel đã có và test local `:4280` (`401`/`404`/`200`) pass; thiếu `cloudflared`/`vercel` CLI & tunnel công cộng được ủy quyền để test live từ Vercel |

### 8.3. Ma trận Tương đương Tính năng (Feature Parity Matrix)

| Nhóm tính năng | Supabase Online (D1) | Docker Basic | Docker Pro | Docker Enterprise | Mức độ bằng chứng |
|---|---|---|---|---|---|
| **Auth / RBAC / Session** | PASS (unauth/config kiểm chứng; UI full chưa chạy lại) | PASS | PASS | PASS | Local API + Playwright UI + DB |
| **Store Management (`/settings/stores`)** | PASS (read-only) / NOT TESTED (mutation) | PASS | PASS | PASS | API + PostgreSQL (`public`/`pro_*`/`greenplus_tenant`) + Playwright UI |
| **Catalog (Products / Categories)** | PASS (Client read `95`/`19`) | PASS | PASS (Client read) | PASS (Client read) | Local API + contract tests |
| **Checkout (`checkout-selected`, `buy-now`)** | NOT TESTED (bảo vệ data prod) | PASS (`201` cả 2 luồng) | Contract PASS | Contract PASS | Local API + PostgreSQL (`orders`, `deliveries`) |
| **Shipper Delivery Lifecycle** | NOT TESTED (bảo vệ data prod) | PASS (`completed`/`delivered`) | Cross-tenant `409` PASS | Contract PASS | Local API + PostgreSQL + negative RBAC |
| **Storage (Upload / Signed / Range / Delete)** | Read URLs PASS | PASS (`:8340` full roundtrip) | Shared gateway `:8340` | Shared gateway `:8340` | Local API + SeaweedFS HTTP (`200/201/206/404`) |
| **Realtime SSE (`/api/activity/stream`)** | NOT TESTED | PASS (`event: activity` real) | PASS (`admin-docker-probe`) | PASS (`admin-docker-probe`) | Live SSE stream + `403` cross-store |
| **AI Assist (`:8100` & Portal AI/Support)** | Independent | PASS | Shared `:8100` (contract) | Shared `:8100` (contract) | Direct `:8100` (`5x200`) + Admin/Client/Shipper API + offline `503` |

> **Lưu ý kiểm thử nặng**: Các bộ test tải (`k6`), Playwright full-matrix (`tests/e2e/docker-full-cutover.spec.ts`), và `npm run build` toàn monorepo chưa chạy trong phiên cắt chuyển nhanh này -> giữ `applicationParity: false` và ghi rõ phạm vi **NOT TESTED** cho phần chứng nhận tải/full-CI.

---

## 9. Xác minh Tính chính xác của Bản đồ

- Kiểm tra tự động bằng PowerShell (`Test-Path` cho mọi đường dẫn tương đối và đối chiếu script trong [package.json](file:///f:/2026-2027/GreenPlus/GreenPlus/package.json)): **0 đường dẫn sai / thiếu** (ghi nhận chi tiết kết quả chạy tại bước xác minh cuối cùng và trong `CUTOVER_PROGRESS.md`).
- Tất cả cổng (`3000`, `3001`, `3002`, `4200`, `4210`, `4280`, `8100`, `8333`, `8340`, `5055`, `54323`, `4100`), tên bảng/RPC, và UUID demo đã được đối chiếu trực tiếp từ mã nguồn và PostgreSQL thực tế trong phiên này.


### Shared environment policy (2026-12-21)
Root app config: .env only; scripts/lib/root-env.mjs reads it with process env priority, scripts/unify-web-env.mjs plans/archives legacy copies, npm run env:check / npm run env:merge. Generated Docker database secrets in docker/three-tier/.env remain independent. See docs/ENV_CONFIGURATION.md.

### Independent Preview provider operator (incremental)
- `web-admin/src/app/control/page.tsx`: responsive Supabase store list and Docker tenant inventory, service states, maintenance audit, routing, local pgAdmin/business portal shortcuts.
- `web-admin/src/app/api/control-plane/route.ts`: same-origin writes, independent online list and authenticated host operator proxy.
- `scripts/control-plane-operator.mjs`: local-only context and container ownership checks, read-only bounded metric queries, dynamic lifecycle allowlist; no arbitrary SQL/shell endpoint.
- `scripts/canonical-provision-service.mjs`: operator paths on 4210; `scripts/canonical-remote-bridge.mjs`: exact token-protected routes on 4280.
- `control-plane/maintenance.sql`: additive maintenance ledger and routing lease fence, dedicated hosted control project only.
- `npm run docker:check`: Canonical + identity; `npm run docker:legacy-check`: existing legacy sandbox verification, used by its CI job.

### Platform observability
- `web-admin/src/app/control/PlatformViews.tsx`: URL-addressable store detail/diagnostics; routing audit.
- `web-admin/src/app/api/control-plane/route.ts`: authenticated independent read probes, store detail, routing audit, explicit synthetic tests.
- `packages/supabase-shared/src/platform-diagnostics.mjs`: read-only probes, redacted status/latency and explicit Better Stack ingest; `control-plane/diagnostics.sql`: rate-limit + audit admission (third hosted project).
- `scripts/control-plane-operator.mjs`, `scripts/canonical-infrastructure.mjs`: catalog filter and allowlisted CPU/RAM snapshot; `scripts/canonical-remote-bridge.mjs`: protected storage readiness.
- `web-admin/src/app/api/audit/route.ts`, `web-admin/frontend/audit/AuditLogPage.tsx`, `web-admin/frontend/shared/ActivityNotifications.tsx`: shared Manager/Admin scoped polling, fixed-mode employee SSE preserved.
