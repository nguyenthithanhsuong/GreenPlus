# Bản đồ hệ thống, mã nguồn và dữ liệu — GreenPlus

Ngày rà soát: 10/12/2026. Phạm vi: toàn bộ repo GreenPlus; trọng tâm là ba web app, backend, packages dùng chung, AI service, PostgreSQL/Supabase, migrations, mobile/PWA, Docker và CI. Repo không có `migration/` ở root; schema migration ở `supabase/migrations/`.

## 1. Tổng quan kiến trúc

GreenPlus là monorepo npm workspaces + Turborepo cho nền tảng bán lẻ nông sản, gồm ba ứng dụng Next.js độc lập và một AI service. Các web app dùng Next.js App Router với React/TypeScript; `src/app/api/**/route.ts` vừa là REST API vừa là lớp backend-for-frontend. PostgreSQL/Supabase lưu dữ liệu; Supabase Storage phục vụ media; Realtime phát sự kiện. Docker Compose/Nginx cung cấp môi trường self-host và gateway.

| Thành phần | Thư mục | Vai trò | Cổng dev thường dùng |
|---|---|---|---|
| Web Admin | `web-admin/` | Quản trị cửa hàng, người dùng, catalog, kho, đơn, giao hàng, RBAC, báo cáo, AI và audit. | 3000 |
| Web Shipper | `web-shipper/` | Nhận đơn giao, cập nhật trạng thái/vị trí, QR scan, hỗ trợ và AI theo vai trò. | 3001 |
| Web Client | `web-client/` | Khách mua hàng, giỏ/checkout, theo dõi đơn, cộng đồng, nhóm mua, loyalty, hỗ trợ và AI. | 3002 |
| Shared packages | `packages/` | Logic AI, định tuyến tenant, client/database helpers, địa chỉ/vị trí và UI support dùng chung. | — |
| AI service | `services/ai-assist/` | FastAPI service tách riêng cho tác vụ AI, Docker hóa, có kiểm tra key và health. | 8100 (mặc định local) |
| Database/backend platform | `supabase/` | SQL schema/migrations, RLS, RPC, Realtime, Auth, Storage và seed local. | API 54321, DB 54322 local |
| Gateway | `nginx/`, Compose | Nginx route theo virtual host riêng cho Admin, Client và Shipper; API/assets cùng portal. | Compose 8080; demo 4100; canonical 4200 |

### Luồng request chính

```text
Browser / PWA
  → Next.js page (web-*/src/app/**/page.tsx)
  → Route handler (web-*/src/app/api/**/route.ts)
  → backend/core (session, role, tenant/store scope)
  → backend/modules (facade/service/repository/domain rules)
  → Supabase/PostgreSQL (RLS + RPC + triggers + constraints)
  → JSON / Realtime / Storage URL về UI
```

Không phải route nào cũng đi qua module đầy đủ; một số API gọi shared package hoặc repository trực tiếp. Với tác vụ AI, app backend kiểm tra actor/store/quota rồi gọi `packages/ai-core/` hoặc `services/ai-assist/`. `service_role` chỉ được dùng ở server; không đặt key trong biến `NEXT_PUBLIC_*`.

## 2. Cấu trúc repo cấp cao

| Đường dẫn | Nội dung |
|---|---|
| `web-admin/`, `web-client/`, `web-shipper/` | Ba app Next.js; mỗi app có `src/app`, assets `public`, cấu hình build và các lib/backend riêng. |
| `packages/ai-core/` | Client/runtime/policy cho AI, knowledge import, chat, support, guest chat và response types. |
| `packages/location/` | Tính phí vận chuyển và xử lý vị trí/địa lý dùng chung. |
| `packages/supabase-shared/` | Supabase client, business API, account security, policy, crypto identity, traceability integrity và CRUD relationship metadata. |
| `packages/support-ui/` | UI tái sử dụng cho xác thực, bảo mật tài khoản, live support, theme và feedback. |
| `packages/tenant-routing/` | Registry, schema validation, adapter PostgREST/Postgres và định tuyến datasource theo tenant. |
| `services/ai-assist/` | FastAPI app, dependency, tests và Docker image cho AI service. |
| `supabase/migrations/` | 26 migration SQL tuần tự `0001`–`0026`. |
| `supabase/tests/database/` | Kiểm tra contract SQL/RLS/tenant/support/business-security. |
| `scripts/` | Công cụ dev/local, CI, Docker, schema, migration, seed, diagnostics, package và maintenance. |
| `docker/` | Compose image/config; `three-tier/` chứa gateway, backend, schema bundle, tài liệu và công cụ nhiều tầng. |
| `nginx/` | Reverse proxy và route gateway cho ba app/API. |
| `mobile/` | PWA/TWA guides/assets và Flutter skeletons cũ; Flutter skeleton chưa phải app production theo README. |
| `tests/` | Test cấp repo, integration, e2e, fixtures và CI contracts. Mỗi app cũng có test riêng. |
| `docs/`, `examples/`, `reports/`, `artifacts/`, `backups/` | Tài liệu hướng dẫn, dữ liệu mẫu, báo cáo, đầu ra kiểm tra và bản sao lưu; không phải runtime module. |
| `.github/workflows/` | CI, kiểm tra deploy/staging/production, bảo vệ publish image. |

## 3. Frontend — cấu trúc và chức năng

### Cấu trúc chung của Admin và Client

| Folder/file | Trách nhiệm |
|---|---|
| `src/app/` | Next App Router. `page.tsx` là page UI; `layout.tsx` layout; route group/segment tạo URL; `api/**/route.ts` là REST handlers. |
| `src/app/api/` | API cùng origin cho session, nghiệp vụ, upload, AI, support, health và OpenAPI. Route động `[id]` nhận tham số URL. |
| `src/components/` | Component UI dùng trong app; auth component được chia sẻ ở `src/components/auth/`. |
| `src/lib/` | Supabase client, logger, OpenAPI, permission hooks, stores/state và helper dùng UI. |
| `src/lib/stores/` | Zustand/state cho auth hoặc chọn cửa hàng; tách state trình duyệt khỏi truy cập DB. |
| `public/` | Icon, PWA/static assets được phục vụ trực tiếp. |
| `backend/core/` | Kết nối Supabase, parse session/request, lỗi, permission và tenant/store scope. |
| `backend/modules/<domain>/` | Code backend theo nghiệp vụ. Chi tiết vai trò module ở mục 4. |
| `package.json`, `tsconfig.json`, `next.config.*`, `eslint.config.*` | Scripts và cấu hình build, typecheck, lint, route alias, security headers/Sentry tùy app. |

### Web Admin (`web-admin/src/app`)

| Khu vực route/page | Người dùng làm gì |
|---|---|
| `/`, `/dashboard`, `/system`, `/backend`, `/backend/storage` | Dashboard, kiểm tra trạng thái dịch vụ và cấu hình backend/storage. |
| `/login`, `/account-security` | Đăng nhập Admin và bảo mật tài khoản/MFA/session. |
| `/products`, `/categories`, `/suppliers`, `/batches`, `/prices`, `/inventories` | Quản lý catalog, nhà cung cấp, lô/hạn dùng, giá và tồn kho. |
| `/orders`, `/deliveries`, `/shippers`, `/complaints` | Quản lý đơn, shipper, trạng thái giao và khiếu nại. |
| `/customers`, `/users`, `/roles`, `/audit` | Người dùng, vai trò/quyền và nhật ký. |
| `/reports`, `/settings/**`, `/help` | Báo cáo, cửa hàng, shipping, store selection/demo và trợ giúp. |
| `/greencreators` | Nội dung cộng đồng/GreenCreators và media. |
| `/ai/**` | Dashboard AI, alerts, chat, complaint triage, knowledge, forecast, promotions/suggestions, support và Docker preview. |
| `/api/**` | REST backend tương ứng; nhóm chính: auth/session, catalog/kho, orders/payments, users/roles/stores, delivery, AI, support, audit, reports, upload, traceability, tenant demo, OpenAPI/health. |

### Web Client (`web-client/src/app`)

| Khu vực route/page | Người dùng làm gì |
|---|---|
| `/`, `/dashboard`, `/category`, `/category-products/[categoryId]`, `/product-detail/[productId]` | Khám phá sản phẩm, danh mục, chi tiết sản phẩm và giá/tồn. |
| `/cart`, `/payment`, `/orders`, `/orders/[orderId]`, `/orders/[orderId]/payment` | Giỏ hàng, thanh toán và xem đơn/trạng thái. Checkout gửi idempotency key để tránh tạo đơn trùng khi retry. |
| `/login`, `/register`, `/profile/**`, `/account-security` | Tài khoản, hồ sơ, địa chỉ, thay mật khẩu, khóa account, lịch sử giao dịch, QR batch và cấu hình. |
| `/green-creators/**`, `/green-upload`, `/group-purchase/**`, `/subscriptions` | Bài cộng đồng, upload nội dung, mua chung và đăng ký mua định kỳ. |
| `/complaints`, `/support/**`, `/help` | Khiếu nại, live support/inquiry, hướng dẫn. |
| `/ai/chat`, `/ai/recipes`, `/ai/promotions` | Chat, công thức và thông tin khuyến mãi AI. |
| `/install`, `/manifest.ts`, `PwaRegister.tsx`, `/.well-known/assetlinks.json` | Cài PWA/TWA và manifest/association Android. |
| `/api/**` | REST backend cho account/auth, addresses, cart/orders/payments, products, community, reviews, group buying, subscriptions, AI, support, shipping quote, location, traceability, loyalty, health/OpenAPI. |

### Web Shipper (`web-shipper/src`)

| Folder/route | Trách nhiệm |
|---|---|
| `src/app/` | Pages `/`, `/login`, `/profile`, `/scan`, `/support/**`, `/ai/chat`, `/help`, `/install`, account security; các route `/api/auth`, `/api/shipper/deliveries/**`, availability, location, support và health. |
| `src/frontend/dashboard/` | Dashboard shipper và navigation. |
| `src/frontend/map/` | Map panel/canvas cho địa chỉ/đơn. |
| `src/frontend/profile/` | Hồ sơ và bật/tắt availability. |
| `src/frontend/scan/` | QR scanner và lazy loading camera. |
| `src/frontend/shared/` | Shell, modal, status badge, info row. |
| `src/frontend/ai/` | Chat AI và UI support shipper. |
| `src/lib/delivery-contract.*`, `delivery-types.ts` | Contract/type trạng thái giao hàng. |
| `src/lib/shipper-*.mjs`, `*.d.mts`, `shipper-session.ts` | Kiểm tra session, auth dùng chung, profile và security helpers. `.d.mts` khai báo kiểu TypeScript cho module `.mjs`. |
| `src/server/` | Xác thực page/session, Supabase DB access, actor AI và delivery queries ở server. |

### Cách hiểu types

- SQL type là kiểu lưu trữ thật trong PostgreSQL; `uuid`, `text`, `varchar(n)`, `integer`, `bigint`, `numeric(p,s)`, `boolean`, `date`, `time`, `timestamptz`, `jsonb`, `double precision` không tương đương tuyệt đối với kiểu TypeScript.
- `numeric` thường được driver trả về dạng string để tránh mất chính xác; `date`/timestamp thường thành string ISO ở JSON; UUID là string; `jsonb` được biểu diễn bằng object/interface TS.
- `*.types.ts`, `delivery-types.ts`, `databaseRelationships.ts`, `crudPresets.ts` là kiểu/metadata ứng dụng, không phải migration hay schema compiler. Không tìm thấy một generated `Database` type duy nhất làm source-of-truth cho toàn repo; đối chiếu migration cùng module types và runtime API.

## 4. Backend — folder, file và vai trò

Các route handlers của Next.js là HTTP entry points. Backend domain nằm trong `web-admin/backend/` và `web-client/backend/`; shipper giữ server helpers riêng. Mẫu module thường là `facade → service → repository`, cộng thêm `types`, `states`, `strategies`, `observers` khi domain cần. Facade gom use case; service giữ nghiệp vụ; repository truy vấn; state/strategy mô hình hóa trạng thái hoặc lựa chọn thuật toán; observer phát side effects.

### Web Admin backend

| Folder | Nội dung và file tiêu biểu |
|---|---|
| `backend/core/` | `supabase.ts` kết nối DB; `authorization.ts`, `manager-scope.ts` kiểm tra quyền; `tenant-request.ts`, `tenant-store.ts`, `tenant-data.ts`, `tenant-postgrest.*`, `store-user-scope.*` thực thi scope cửa hàng; `errors.ts` chuẩn hóa lỗi; `docker-gateway.*` gọi sandbox/gateway; `user-address.*`, `tenant-list-pages.*` helper dùng chung. |
| `modules/admin-auth/` | `auth.repository.ts`, `auth.types.ts`, facade/observer/state và password/profile-image strategies cho quản trị viên. |
| `modules/auth/` | Các helper auth cấp app được route dùng chung. |
| `modules/users/`, `roles/`, `stores/` | CRUD tài khoản, role/permission và cấu hình cửa hàng; mỗi module có repository/service/types/facade và state/strategy khi cần. |
| `modules/products/`, `categories/`, `suppliers/`, `batches/`, `prices/` | Quản lý catalog và đầu vào sản phẩm/lô/giá. |
| `modules/inventory/` | Tồn kho, transaction, trạng thái và validation strategy. |
| `modules/orders/`, `payments/`, `delivery-tracking/` | Order/tracking, payment strategy (COD/MoMo/VNPay), giao hàng và chuyển trạng thái. |
| `modules/complaints/` | Quản lý khiếu nại, service/repository/types/facade. |
| `modules/greencreators/`, `community/` | Duyệt/quản lý nội dung và tương tác cộng đồng. |
| `modules/traceability/` | QR parsing, truy vấn truy xuất nguồn gốc. |
| `modules/ai-assist/` | Actor, chat, alerts, cron, database access, forecasts/insights, knowledge, promotions, triage, quota và types. |

### Web Client backend

| Folder | Nội dung và file tiêu biểu |
|---|---|
| `backend/core/` | `supabase.ts`, `request-auth.ts`, `require-customer-page.ts`, `store-context.ts`, `tenant-authorization.ts`, `errors.ts`. Xác thực khách, resolve store và giới hạn quyền/tenant. |
| `modules/customer-auth/` | Repository, facade, auth types, state, observer, password hash và profile image strategy. |
| `modules/addresses/` | `saved-address.mjs` + `.d.mts` truy cập/kiểm tra địa chỉ đã lưu. |
| `modules/products/`, `categories/`, `blogs/` | Catalog, tồn theo lô, search, query policy và nội dung blog. |
| `modules/cart/`, `orders/`, `shipping/` | Cart, checkout/order, trạng thái đơn và phí giao. |
| `modules/community-posts/`, `complaints/`, `reviews/` | Nội dung, media, tương tác, khiếu nại và đánh giá. |
| `modules/group-purchases/`, `subscriptions/`, `loyalty/` | Mua chung, subscriptions và điểm thưởng. |
| `modules/ai-assist/`, `traceability/`, `testing/` | Actor/complaint classification, QR/batch và testing options. |
| Mẫu trong module | `*.repository.ts` đọc/ghi; `*.service.ts` use-case; `*.types.ts` DTO/domain; `facades/` API nội bộ; `states/` lifecycle; `strategies/` validation/query/storage; `observers/` event/side effects. Không phải mọi module đều có từng loại file. |

### Shipper backend

`web-shipper/src/server/` là server domain layer thay cho một thư mục `backend/modules`: `shipper-auth.ts` auth; `shipper-db.ts` DB client; `shipper-deliveries.ts` truy vấn/cập nhật giao hàng; `require-page-session.ts` page guard; `ai-actor.ts` actor cho AI. API route handlers tại `src/app/api/shipper/**` gọi helper server này. Contract/status logic nằm trong `src/lib/delivery-contract.mjs`, `.d.mts`, `delivery-types.ts`.

### API route inventory theo app

| Prefix | Chủ sở hữu | Nhóm endpoints |
|---|---|---|
| `web-admin/src/app/api/` | Admin | `auth`, `users`, `roles`, `permissions`, `stores`, `products/categories/suppliers/batches/prices/inventory`, `orders/payments/deliveries/complaints`, `reports`, `audit`, `storage`, `traceability`, `greencreators`, `ai`, `support`, `tenant-demo`, `health`, `openapi`. |
| `web-client/src/app/api/` | Client | `auth/account/account-security`, `products/categories/cart/orders/payments/shipping`, `reviews/complaints/group-purchases/subscriptions`, `blogs/community`, `addresses/location/geocode/traceability`, `loyalty`, `ai`, `support`, `health`, `openapi`. |
| `web-shipper/src/app/api/` | Shipper | `auth`, `shipper/availability`, `shipper/deliveries`, `location`, `account-security`, `ai`, `support`, `health`, `openapi`. |

Route inventory là nhóm chức năng; method và payload chính xác phải đọc `route.ts` tương ứng. API chạy trên app Next server; không có một NestJS/Express monolith riêng.

## 5. Shared packages và AI service

| Folder | Files/exports quan trọng | Công dụng |
|---|---|---|
| `packages/ai-core/` | `ai-client`, `chat-runtime`, `chat-server`, `general-support`, `guest-chat`, `knowledge-import`, `order-insights`, `policy`, `response`, `serverless-ai`, `support-policy`, `support-server` (mỗi `.mjs` có thể có `.d.mts`). | Logic AI không gắn với một UI cụ thể: policy, actor context, prompts/response, support, quota/client/server. |
| `packages/location/` | `index.mjs`, `shipping-fee.mjs` và declarations. | Tính khoảng cách/địa chỉ/phí ship dùng chung. |
| `packages/supabase-shared/src/` | `supabaseClient.ts`, `business-api.mjs`, `accessPolicy.ts`, `client-portal-policy.mjs`, `account-actions.mjs`, `account-security.mjs`, `identity-crypto.mjs`, `traceability-integrity.mjs`, `crudPresets.ts`, `databaseRelationships.ts`, `logger.ts`, `index.ts`. | Supabase API/policy, account và crypto helpers, integrity, logger và metadata quan hệ. |
| `packages/support-ui/` | `LiveSupportView.tsx`, `AccountSecurity.tsx`, `AuthOptions.tsx`, `ThemePreferences.tsx`, `MSG.*`, `theme.css`, auth feedback. | Component support, auth/MFA, theme và nội dung UI dùng lại. |
| `packages/tenant-routing/` | `registry.mjs`, `tenant-schema.mjs`, `postgres-adapter.mjs`, `postgrest-adapter.mjs`, `index.mjs` + declarations. | Validate registry/schema tenant và chọn adapter/cơ sở dữ liệu theo tier. Đây là khả năng routing; không đồng nghĩa toàn bộ production data đã tách DB vật lý. |
| `services/ai-assist/app/` | FastAPI routes/application, auth/dependencies và logic service (đọc README để xem endpoint/model cụ thể). `tests/` kiểm tra service; `Dockerfile`, `requirements.txt` build runtime. | AI service độc lập được các app gọi qua URL nội bộ, có shared secret và health gate; không truy cập browser trực tiếp. |

## 6. Database — data dictionary schema sau migrations

Phần dưới là các cột được khai báo trong baseline và cộng dồn migrations hiện có. Ký hiệu: `?` = cho phép NULL (trừ khi ghi `NOT NULL`); `PK` = primary key; `FK` = foreign key. Những cột có `store_id` được thêm nullable ở migration `0005` trừ các bảng mới khai báo `NOT NULL`. SQL migration là nguồn chính xác; default/constraint được nêu khi quan trọng. Các cột app-only hoặc view không được suy ra thành cột DB.

### 6.1 Tài khoản, tenant và audit

| Table | Cột và kiểu PostgreSQL | Khóa/ý nghĩa |
|---|---|---|
| `users` | `user_id uuid PK`; `role_id uuid FK?`; `name varchar(100)`; `email varchar(255)`; `password varchar(255)`; `phone varchar(20)?`; `address varchar(255)?`; `status varchar(20) DEFAULT 'active'`; `created_at timestamptz?`; `image_url text?`; `store_id uuid?`; `latitude numeric(10,7)?`; `longitude numeric(10,7)?`; `loyalty_points bigint NOT NULL DEFAULT 0`; `self_locked boolean NOT NULL DEFAULT false`; `google_subject text UNIQUE?`; `mfa_secret text?`; `mfa_last_step bigint NOT NULL DEFAULT -1` | Role qua `role_id`; `store_id` là legacy/default-store hint. `0024` lowercase email + unique index case-insensitive; trigger revoke session khi credential/status/role/MFA đổi. |
| `roles` | `role_id uuid PK`; `role_name varchar(30)`; `description text?`; `is_customer boolean?`; `is_admin boolean?`; `is_manager boolean?`; `is_employee boolean?`; `is_shipper boolean?` | Cờ role legacy còn tồn tại; RBAC registry bổ sung ở `permissions`/`role_permissions`. |
| `stores` | `store_id uuid PK`; `name varchar(150)`; `description text?`; `address varchar(255)`; `ward varchar(100)?`; `district varchar(100)?`; `city varchar(100)?`; `phone varchar(20)?`; `email varchar(255)?`; `manager_id uuid`; `status varchar(20) DEFAULT 'active'`; `latitude numeric(10,7)?`; `longitude numeric(10,7)?`; `opening_time time?`; `closing_time time?`; `created_at timestamptz?`; `updated_at timestamptz?` | Tenant root. Một số business tables FK `store_id` tới đây. |
| `store_members` | `store_id uuid NOT NULL FK`; `user_id uuid NOT NULL FK`; `role_id uuid NOT NULL FK`; `status varchar(20) NOT NULL DEFAULT 'active'`; `created_at timestamptz NOT NULL DEFAULT now()` | Membership cửa hàng; status active/inactive; manager/staff sync trigger ở `0011`. |
| `store_settings` | `store_id uuid PK/FK`; `theme varchar(20) DEFAULT 'light'`; `logo_url text?`; `currency varchar(3) DEFAULT 'VND'`; `shipping_config jsonb DEFAULT {}`; `payment_config jsonb DEFAULT {}`; `feature_flags jsonb DEFAULT {}`; `updated_at timestamptz DEFAULT now()` | Một cấu hình mỗi store; theme light/dark/system. Secret không lưu plaintext tại đây. |
| `platform_admins` | `user_id uuid PK/FK`; `created_at timestamptz DEFAULT now()` | Gán admin nền tảng tường minh. |
| `permissions` | `id uuid PK`; `key text UNIQUE`; `description text DEFAULT ''`; `created_at timestamptz DEFAULT now()` | key regex chữ thường/chấm/gạch dưới. |
| `role_permissions` | `role_id uuid FK`; `permission_id uuid FK` | Nối role–permission; cascade delete; cặp role/permission duy nhất. |
| `user_devices` | `id uuid PK`; `user_id uuid FK`; `device_id text`; `platform text`; `push_token text?`; `enabled boolean DEFAULT true`; `last_seen_at timestamptz?` | `platform`: android/ios/web; account xóa thì device cascade. |
| `audit_logs` | `id uuid PK`; `store_id uuid FK?`; `actor_id uuid FK?`; `action text`; `entity text`; `entity_id uuid?`; `before_data jsonb?`; `after_data jsonb?`; `request_id text?`; `created_at timestamptz DEFAULT now()` | `store_id NULL` được dùng cho platform events; indexes theo thời gian/entity/action/actor. |
| `tenant_storage_registry` | `store_id uuid PK/FK`; `storage_tier text DEFAULT 'regular'`; `storage_provider text DEFAULT 'supabase-postgres'`; `storage_key text DEFAULT 'primary'`; `provisioning_state text DEFAULT 'ready'`; `created_at timestamptz`; `updated_at timestamptz` | Enum/check: tier regular/pro/enterprise; provider supabase-postgres/docker-postgres/external-postgres; state pending/provisioning/ready/failed/disabled. Registry service-role only. |
| `gp_sessions` | `id uuid UNIQUE`; `token_hash text PK`; `user_id uuid FK`; `portal text`; `created_at timestamptz`; `expires_at timestamptz`; `revoked_at timestamptz?`; `device_label text DEFAULT 'Browser'` | portal admin/client/shipper; không lưu raw token. |
| `gp_login_limits` | `key text PK`; `window_start timestamptz`; `attempts integer CHECK > 0` | Counter login giới hạn theo key hash; RPC `gp_login_limit` dùng cửa sổ 15 phút. |
| `gp_auth_challenges` | `token_hash text PK`; `user_id uuid FK`; `purpose text`; `portal text`; `expected_email text`; `expected_subject text?`; `expires_at timestamptz` | purpose google/reset; portal admin/client/shipper; token challenge one-time/expiry. |

### 6.2 Sản phẩm, nhà cung cấp, kho và giá

| Table | Cột và kiểu PostgreSQL | Khóa/ý nghĩa |
|---|---|---|
| `suppliers` | `supplier_id uuid PK`; `name varchar(150)`; `address varchar(255)`; `certificate varchar(255)?`; `status varchar(20) DEFAULT 'pending'`; `description text?`; `created_at timestamptz?`; `store_id uuid?` | Nhà cung cấp thuộc store sau tenant migration. |
| `categories` | `category_id uuid PK`; `name varchar(100)`; `description text?`; `image_url text?`; `created_at date?`; `store_id uuid?` | Product tham chiếu category_id (baseline FK/index theo SQL). |
| `products` | `product_id uuid PK`; `category_id uuid?`; `name varchar(150)`; `description text?`; `unit varchar(20)`; `image_url text?`; `status varchar(20) DEFAULT 'active'`; `created_at timestamptz?`; `nutrition text?`; `store_id uuid?` | status active/inactive; batches/prices/reviews tham chiếu product hoặc batch. |
| `batches` | `batch_id uuid PK`; `product_id uuid?`; `supplier_id uuid?`; `harvest_date date`; `expire_date date`; `quantity integer`; `qr_code varchar(255)?`; `status varchar(20) DEFAULT 'available'`; `created_at date?`; `updated_at date?`; `import_price numeric? DEFAULT 0`; `store_id uuid?` | status pending/available/expired/sold_out; import_price >= 0. |
| `prices` | `price_id uuid PK`; `batch_id uuid?`; `price numeric(10,2)`; `date date`; `created_at date?`; `status varchar?`; `store_id uuid?` | status pending/active/inactive; giá gắn theo batch/thời điểm. |
| `inventory` | `inventory_id uuid PK`; `batch_id uuid?`; `quantity_available integer`; `quantity_reserved integer? DEFAULT 0`; `last_updated timestamptz?`; `store_id uuid?` | Checkout khóa row để tránh oversell. |
| `inventory_transactions` | `transaction_id uuid PK`; `batch_id uuid?`; `type varchar(20)`; `quantity integer`; `note varchar(255)?`; `created_at timestamptz?`; `store_id uuid?` | Audit biến động số lượng. |
| `inventory_alerts` | `id uuid PK`; `store_id uuid NOT NULL FK`; `product_id uuid NOT NULL`; `batch_id uuid?`; `type text`; `severity text DEFAULT 'medium'`; `days_to_expiry integer?`; `predicted_stockout_date date?`; `status text DEFAULT 'open'`; `model_version text?`; `created_at timestamptz` | type low_stock/near_expiry/overstock; severity low/medium/high/critical; status open/acknowledged/resolved. |

### 6.3 Giỏ hàng, đơn hàng, thanh toán và giao hàng

| Table | Cột và kiểu PostgreSQL | Khóa/ý nghĩa |
|---|---|---|
| `carts` | `cart_id uuid PK`; `user_id uuid?`; `created_at timestamptz?`; `updated_at timestamptz?`; `store_id uuid?` | Giỏ theo user/store. |
| `cart_items` | `cart_item_id uuid PK`; `cart_id uuid?`; `product_id uuid?`; `quantity integer`; `note varchar(255)?`; `created_at timestamptz?`; `store_id uuid?` | Dòng hàng giỏ; `fn_broadcast_cart_items` phát sự kiện Realtime. |
| `orders` | `order_id uuid PK`; `user_id uuid?`; `order_date timestamptz?`; `status varchar(20) DEFAULT 'pending'`; `total_amount numeric(10,2)`; `delivery_address varchar(255)`; `delivery_fee numeric(10,2)? DEFAULT 0`; `note text?`; `created_at timestamptz?`; `updated_at date?`; `store_id uuid?`; `delivery_latitude numeric(10,7)?`; `delivery_longitude numeric(10,7)?` | Status pending/confirmed/preparing/delivering/completed/cancelled; `updated_at` legacy là DATE; tọa độ thêm ở `0012`. |
| `order_items` | `order_item_id uuid PK`; `order_id uuid?`; `product_id uuid?`; `batch_id uuid?`; `quantity integer`; `price numeric(10,2)`; `note varchar?`; `store_id uuid?` | Chụp giá/batch ở thời điểm đặt hàng. |
| `payments` | `payment_id uuid PK`; `order_id uuid?`; `method varchar(30)`; `status varchar(20) DEFAULT 'pending'`; `amount numeric(10,2)`; `transaction_id varchar(255)?`; `payment_date timestamptz?`; `store_id uuid?` | method cod/momo/vnpay/bank_transfer; status pending/paid/failed. |
| `deliveries` | `delivery_id uuid PK`; `order_id uuid?`; `employee_id uuid?`; `status varchar(20) DEFAULT 'assigned'`; `pickup_time timestamptz?`; `delivery_time timestamptz?`; `note text?`; `store_id uuid?` | status assigned/picked_up/delivering/delivered; trigger hoàn tất order khi giao thành công. |
| `checkout_requests` | `user_id uuid FK`; `store_id uuid FK`; `idempotency_key text`; `request_hash text`; `order_id uuid? FK`; `created_at timestamptz` | Khóa duy nhất theo user/store/idempotency key; ghi kết quả checkout để retry không tạo đơn trùng. |
| `gp_customer_addresses` | `id uuid PK`; `user_id uuid FK`; `label text`; `address text`; `latitude double precision`; `longitude double precision`; `is_default boolean DEFAULT false`; `created_at timestamptz` | Tọa độ trong range hợp lệ; partial unique index một default/user; API giới hạn 20 địa chỉ và tự chọn default khi cần. |
| `gp_shipper_availability` | `user_id uuid FK`; `store_id uuid FK`; `available boolean DEFAULT false`; `updated_at timestamptz` | PK `(user_id,store_id)`; chỉ shipper active là store member được ghi. |
| `gp_delivery_positions` | `delivery_id uuid PK/FK`; `shipper_id uuid FK`; `store_id uuid FK`; `latitude double precision`; `longitude double precision`; `recorded_at timestamptz` | Chỉ tọa độ gần nhất; cập nhật có throttle; trigger xóa khi delivery đổi status/shipper/store. |
| `gp_loyalty_ledger` | `order_id uuid PK/FK`; `user_id uuid FK`; `store_id uuid FK`; `points bigint CHECK >= 0`; `created_at timestamptz` | Một record/order; award chỉ khi order completed, payment paid và delivery delivered; tránh cộng trùng. |

### 6.4 Nội dung, cộng đồng và mua chung

| Table | Cột và kiểu PostgreSQL | Khóa/ý nghĩa |
|---|---|---|
| `posts` | `post_id uuid PK`; `user_id uuid?`; `title varchar(200)`; `content text`; `type varchar(20)`; `status varchar(20) DEFAULT 'pending'`; `created_at timestamptz?`; `store_id uuid?` | type blog/video/community; status pending/approved/rejected. |
| `post_medias` | `media_id uuid PK`; `post_id uuid NOT NULL`; `media_url text?`; `store_id uuid?` | Media đính kèm post. |
| `post_interactions` | `interaction_id uuid PK`; `post_id uuid?`; `user_id uuid?`; `type varchar`; `comment text?`; `created_at date?`; `status varchar?`; `store_id uuid?` | Like/comment/status theo implementation app. |
| `reviews` | `review_id uuid PK`; `user_id uuid?`; `product_id uuid?`; `rating integer`; `comment text?`; `created_at timestamptz?`; `store_id uuid?` | rating check 1–5. |
| `subscriptions` | `subscription_id uuid PK`; `user_id uuid?`; `product_id uuid?`; `schedule varchar(50)`; `status varchar(20) DEFAULT 'active'`; `start_date date`; `end_date date?`; `store_id uuid?` | Lịch mua lặp; status theo constraint baseline. |
| `group_buys` | `group_id uuid PK`; `product_id uuid?`; `leader_id uuid?`; `target_quantity integer`; `current_quantity integer? DEFAULT 0`; `min_quantity integer`; `discount_price numeric(10,2)?`; `deadline timestamptz`; `status varchar(20) DEFAULT 'open'`; `store_id uuid?` | status open/success/failed/closed. |
| `group_buy_members` | `id uuid PK`; `group_id uuid?`; `user_id uuid?`; `quantity integer`; `joined_at timestamptz?`; `store_id uuid?` | Thành viên và lượng mua trong group. |
| `complaints` | `complaint_id uuid PK`; `user_id uuid?`; `order_id uuid?`; `type varchar(30)`; `description text`; `status varchar(20) DEFAULT 'pending'`; `created_at timestamptz?`; `resolved_at timestamptz?`; `reject_reason text?`; `store_id uuid?` | status pending/resolved/rejected. |

### 6.5 Khuyến mãi, AI và hỗ trợ

| Table | Cột và kiểu PostgreSQL | Khóa/ý nghĩa |
|---|---|---|
| `promotion_suggestions` | `id uuid PK`; `store_id uuid FK`; `product_id uuid`; `batch_id uuid?`; `suggested_discount_pct numeric(5,2)`; `suggested_start_at timestamptz`; `suggested_end_at timestamptz`; `reason text`; `expected_sell_through numeric(5,2)?`; `model_version text`; `status text DEFAULT 'pending'`; `decided_by uuid? FK`; `decided_at timestamptz?`; `created_at timestamptz` | discount >0–100; expected sell-through 0–100; status pending/accepted/rejected/expired. Unique `(store_id,id)`. |
| `promotions` | `id uuid PK`; `store_id uuid FK`; `scope text`; `product_id uuid`; `batch_id uuid?`; `discount_type text`; `discount_value numeric(12,2)`; `start_at timestamptz`; `end_at timestamptz`; `source text DEFAULT 'manual'`; `suggestion_id uuid?`; `status text DEFAULT 'draft'`; `created_by uuid? FK`; `created_at timestamptz`; `image_url text?` | Scope product/batch; discount percentage/fixed_amount; source manual/ai_suggestion; status draft/active/paused/expired/cancelled. Checkout validate store, time, status, batch. |
| `ai_knowledge` | `id uuid PK`; `store_id uuid FK`; `question varchar(300)`; `answer text`; `enabled boolean DEFAULT true`; `created_by uuid? FK`; `updated_at timestamptz`; `review_status text?`; `audience text NOT NULL DEFAULT 'customer'`; `reviewed_by uuid? FK`; `reviewed_at timestamptz?`; `deleted_at timestamptz?`; `guest_visible boolean NOT NULL DEFAULT false` | answer length 1–6000; review workflow draft/pending/approved/rejected/archived (the exact accepted set is in `0020`); guest visibility resets on content/policy changes. |
| `ai_conversations` | `id uuid PK`; `store_id uuid FK`; `actor_id uuid FK`; `role varchar(20)`; `created_at timestamptz` | Role admin/manager/employee/shipper/customer. |
| `ai_messages` | `id uuid PK`; `store_id uuid FK`; `conversation_id uuid`; `actor_id uuid FK`; `question text`; `answer text`; `answer_mode varchar(50)`; `confidence numeric(5,4) DEFAULT 0`; `source_ids jsonb DEFAULT []`; `handoff boolean DEFAULT false`; `created_at timestamptz` | Question 2–1500 chars, answer ≤6000, confidence 0–1. |
| `ai_forecasts` | `id uuid PK`; `store_id uuid FK`; `product_id uuid FK`; `batch_id uuid? FK`; `available integer`; `predicted_daily_units numeric(12,3)`; `predicted_14d_units numeric(12,2)`; `predicted_stockout_date date?`; `days_to_expiry integer?`; `training_days integer`; `validation_mae numeric(12,3)?`; `confidence text`; `model_version text`; `created_at timestamptz` | Counts nonnegative; confidence low/medium/high. |
| `ai_complaint_triage` | `complaint_id uuid PK/FK`; `store_id uuid FK`; `category text`; `priority text`; `confidence numeric(5,4)`; `model_version text`; `reviewed_by uuid? FK`; `reviewed_at timestamptz?`; `created_at timestamptz` | Priority normal/medium/high; confidence 0–1. |
| `ai_usage_windows` | `store_id uuid FK`; `actor_id uuid FK`; `action text`; `hour_bucket timestamptz`; `request_count integer DEFAULT 0` | Check count >=0; composite key supports quota bucket. |
| `support_threads` | `id uuid PK`; `store_id uuid FK`; `order_id uuid FK`; `customer_id uuid FK`; `shipper_id uuid? FK`; `status text DEFAULT 'open'`; `is_escalated boolean DEFAULT false`; `created_at timestamptz` | status open/resolved; trigger xác nhận customer/shipper có quan hệ với cùng order. |
| `support_messages` | `id uuid PK`; `store_id uuid FK`; `thread_id uuid`; `sender_id uuid FK`; `sender_role text`; `body text`; `created_at timestamptz` | role admin/manager/employee/shipper/customer; body 1–2000 chars. |
| `support_inquiries` | `id uuid PK`; `store_id uuid FK`; `created_by uuid FK`; `created_role text`; `subject text`; `status text DEFAULT 'open'`; `is_escalated boolean DEFAULT false`; `created_at timestamptz`; `updated_at timestamptz` | Role customer/shipper/employee/manager; subject 3–160 chars; status open/resolved. |
| `support_inquiry_messages` | `id uuid PK`; `store_id uuid`; `inquiry_id uuid`; `sender_id uuid FK`; `sender_role text`; `body text`; `created_at timestamptz` | role admin/manager/employee/shipper/customer; body 1–2000 chars; tenant/inquiry consistency enforced by SQL constraints/policy. |
| `gp_guest_quota` | `store_id uuid PK/FK`; `hour_start timestamptz`; `attempts integer CHECK >0` | Atomic per-store/hour quota; RPC trả false khi vượt giới hạn. |

### 6.6 Baseline tables cốt lõi khác

Danh sách bảng `0001` còn bao phủ đầy đủ ở các nhóm trên. Tổng bảng nền baseline là 24: `batches`, `cart_items`, `carts`, `categories`, `complaints`, `deliveries`, `group_buy_members`, `group_buys`, `inventory`, `inventory_transactions`, `order_items`, `orders`, `payments`, `post_interactions`, `post_medias`, `posts`, `prices`, `products`, `reviews`, `roles`, `stores`, `subscriptions`, `suppliers`, `users`. Các bảng bổ sung được mô tả ở trên bắt đầu từ tenant core/AI/checkout/security migrations.

### 6.7 Quan hệ dữ liệu trọng tâm

```text
roles ──< users ──< store_members >── stores ──1 store_settings
                         │                 ├──< products ──< batches ──< prices
                         │                 │                     └── inventory / inventory_transactions
users ──< carts ──< cart_items            └──< orders ──< order_items
users ──< orders ──1 payments                 └──1 deliveries ── gp_delivery_positions
orders ──< complaints / reviews               └──< support_threads ──< support_messages
roles ──< role_permissions >── permissions
stores ──< promotions / AI / audit / support / subscriptions / community data
```

Các đường nối mô tả quan hệ nghiệp vụ chính. FK thực tế có nơi nullable hoặc được hoàn thiện dần trong migrations; luôn kiểm tra SQL cụ thể trước khi dựa vào tính toàn vẹn quan hệ. `store_id` thêm vào tables legacy ban đầu nullable và chưa chứng minh tenant cutover đã hoàn tất.

## 7. Supabase, migrations, RLS và vận hành schema

### Migrations `0001`–`0026`

| Migration | Vai trò / hiệu ứng | Ghi chú |
|---|---|---|
| `0001_baseline_greenplus.sql` | Baseline 24 bảng nghiệp vụ, extension, constraints, indexes, grants và trigger Realtime `fn_broadcast_*`. | Historical file được pin hash; không chỉnh file đã apply. |
| `0002_rls_improved_greenplus.sql` | Bật RLS trên 20 bảng còn thiếu. | File ghi chú đã apply thủ công 03/10/2026; service role backend bypass RLS. |
| `0003_align_runtime_status_constraints.sql` | Đồng bộ status constraints của batch/payment với runtime. | Giữ trạng thái hợp lệ nhất quán. |
| `0004_create_tenant_core.sql` | Tạo store membership/settings, platform admin, audit log, devices; migrate membership/admin legacy. | Additive, cần schema 0001–0003. `users.store_id` là hint legacy, không authorization. |
| `0005_add_store_scope.sql` | Thêm nullable `store_id` cho bảng nghiệp vụ hiện hữu. | Expand phase; chưa backfill. |
| `0006_backfill_existing_store.sql` | Gán store cho dữ liệu legacy chưa scope; seed membership tương ứng. | Fail-safe: hệ cũ cần đúng một store; không đoán tenant cho dữ liệu mồ côi. |
| `0007_add_nullable_store_fks.sql` | Index/FK store nullable cho các bảng tenant. | Legacy writes vẫn có thể NULL; code mới phải truyền store. |
| `0008_protect_new_tenant_tables.sql` | Bật RLS trên tenant core. | Không sửa policy cũ; custom `gpc1` không phải Supabase Auth JWT. |
| `0009_features_v2.sql` | Tạo inventory alerts, promotion suggestions và promotions theo store. | Cross-store FK được để enforcement phase sau. |
| `0010_transition_diagnostics.sql` | Chẩn đoán hàng/store scope chưa hoàn tất. | Không claim tenant isolation hoàn chỉnh. |
| `0011_sync_manager_assignment.sql` | Trigger sync manager/store và staff membership. | Giữ membership cũ khi manager chuyển để hỗ trợ nhiều cửa hàng. |
| `0012_verified_delivery_coordinates.sql` | Tọa độ nullable user/order. | Không tự suy đoán vị trí lịch sử; API validate dữ liệu mới. |
| `0013_checkout_cart_atomic.sql` | `checkout_cart`: idempotent checkout, khóa cart/kho, chọn batch FEFO, tạo order/payment/reservation, ghi request và clear cart nguyên tử. | Một transaction; lỗi rollback toàn bộ. Staging trước production. |
| `0014_complete_order_on_delivery.sql` | Trigger hoàn thành order khi delivery delivered, kiểm tra store/status và sửa record cũ hợp lệ. | Order/delivery update chung transaction. |
| `0015_tenant_storage_registry.sql` | Registry provider/tier/state storage cho tenant. | Chỉ chuẩn bị, không chuyển business data; physical routing key không expose browser. |
| `0016_ai_assist_and_communications.sql` | AI knowledge/chat/forecast/triage, support threads/messages, quota, RPC quyết promotion; bật RLS và giới hạn grants. | Check manager membership/lock/audit, xác minh quan hệ người dùng trên order. |
| `0017_checkout_approved_promotions.sql` | Mở rộng `checkout_cart` xét promotion đúng store/status/thời gian/batch. | Giữ atomic/idempotency và inventory lock. |
| `0018_manual_promotions_audit.sql` | RPC tạo promotion do manager yêu cầu, audit action. | Server authorized call. |
| `0019_rbac_audit_foundation.sql` | Tạo permissions/role_permissions, seed built-in roles, audit indexes/triggers, promotion image. | RBAC là additive; role flags chưa bị xóa; tránh log PII/payment. |
| `0020_ai_knowledge_review_workflow.sql` | Lifecycle review FAQ và bulk action all-or-nothing. | Manual review. |
| `0021_ai_knowledge_restore_archived.sql` | Restore archived FAQ về draft, giữ historical key. | Manager/membership validation; service role only. |
| `0022_support_inquiries_and_throttling.sql` | Inquiry/message support scoped store và atomic submission quota. | Manual review, staging trước production. |
| `0023_restrict_privileged_ai_rpcs.sql` | Revoke AI quota/promotion RPC từ PUBLIC/anon/authenticated; grant service_role. | Security correction bằng migration mới, không sửa history. |
| `0024_account_and_loyalty_security.sql` | Session/challenge/login limit/MFA/Google subject/self-lock/loyalty points+ledger và RPC liên quan. | Manual review; DB trước app; existing sessions cần đăng nhập lại. |
| `0025_delivery_addresses_guest_security.sql` | Địa chỉ khách, availability shipper, latest delivery position, guest quota/FAQ visibility và scoped RPC/triggers dọn dữ liệu. | Manual review; giới hạn địa chỉ, tọa độ và xóa vị trí khi giao hàng/status/assignment thay đổi. |
| `0026_atomic_checkout_coordinates.sql` | Checkout RPC lưu tọa độ giao hàng trong cùng transaction. | Cần áp dụng trước khi deploy app bản mới; không sửa lịch sử migration. |

### Security model

- RLS bật trên bảng browser-facing/private; bật RLS không tự tạo policy đúng và không thay thế check session/role/tenant trong API.
- App auth dùng custom session `gpc1`, không dựa `auth.uid()` làm user mapping. Backend resolve token/user/store membership rồi mới dùng DB client/service role.
- Các hàm `SECURITY DEFINER` cần fixed `search_path`, revoke execute mặc định và grant tối thiểu. `0023` sửa ba RPC AI có quyền cũ do baseline grants.
- Migration `0005`–`0007` tạo tenant scope nullable có chủ đích; `0010` diagnostics; xác nhận isolation đòi hỏi kiểm tra cả dữ liệu, API filters, FK, RLS/policies và remote DB.
- `audit_logs` không nên được expose thẳng cho client: before/after JSON có thể nhạy cảm. API audit phải lọc/redact theo quyền.

### Cấu hình và migration gate

| Path | Chức năng |
|---|---|
| `supabase/config.toml` | Project local `GreenPlus`, Postgres 17, API/DB ports, migration + seed, Realtime, Storage buckets, Auth settings. Local config không tự cấu hình hosted project. |
| `supabase/seed.sql` | Seed local; được `db reset` chạy theo cấu hình Supabase local. |
| `scripts/ci/migration-safety.mjs` | Inventory filenames, phân loại auto-safe bằng allowlist fail-closed, so migration remote version thành prefix liên tục; không so nội dung SQL remote. |
| `scripts/ci/supabase-migration-gate.mjs` | `--static`, `--report`, `--require-up-to-date`, và guarded `--apply`. Apply cần main SHA đã CI verify, repo variable cho phép, remote prefix hợp lệ, dry-run liệt kê đúng; không apply migration manual. |
| `scripts/ci/pinned-migration-hash.mjs` | Hash lịch sử chuẩn hóa 9 file CRLF để Windows/Linux checkout có cùng digest. |
| `scripts/ci/supabase-migrations.lock.json` | SHA256 bất biến cho migration 0001–0026. |
| `tests/migration-static.test.mjs`, `tests/pinned-migration-cross-platform.test.mjs` | Sequence, migration diagnostics, lock hash, Docker manifest và grant fix 0023. |
| `supabase/tests/database/001_rls.test.sql` | SQL contract kiểm tra RLS. |
| `supabase/tests/database/002_tenant_security_contract.test.sql` | Tenant scoping và quyền RPC. |
| `supabase/tests/database/003_support_inquiries.test.sql` | Inquiry/security/quota contracts. |
| `supabase/tests/database/004_phase2_business_security.test.sql` | Các business security contracts bổ sung. |
| `docker/three-tier/full-schema/manifest.json`, `bootstrap.sql`, `scripts/three-tier-full-schema.mjs` | Bundle, digest, plan/check/apply schema dành cho Docker three-tier. |

## 8. Frontend-to-database feature map

| Nghiệp vụ | Client UI/API | Admin UI/API | Shipper UI/API | Bảng / logic DB |
|---|---|---|---|---|
| Catalog và giá | Browse/detail/category | CRUD products/categories/suppliers/batches/prices | Read thông tin đơn/batch cần giao | `products`, `categories`, `suppliers`, `batches`, `prices`, `inventory` |
| Giỏ và checkout | Cart, shipping quote, order/payment pages | Theo dõi/điều phối đơn | — | `carts`, `cart_items`, `checkout_requests`, `orders`, `order_items`, `payments`, `checkout_cart()` |
| Giao hàng | Theo dõi vị trí/trạng thái đơn | Gán shipper, theo dõi delivery | Availability, danh sách giao, cập nhật status/location/map/QR | `deliveries`, `gp_shipper_availability`, `gp_delivery_positions`, `orders`, `stores` |
| Tài khoản | Register/login/profile/addresses/security | Quản lý users/roles/stores/account security | Sign-in/profile/security | `users`, `roles`, `store_members`, `gp_sessions`, `gp_auth_challenges`, `gp_login_limits`, `gp_customer_addresses` |
| Cộng đồng | Blogs/posts/comments/media/reviews | Moderation/GreenCreators | — | `posts`, `post_medias`, `post_interactions`, `reviews` |
| AI & promotion | Chat/recipes/guest FAQ | Alerts, forecasts, triage, knowledge, promotion approval, chat | Chat/support | `ai_*`, `promotion_suggestions`, `promotions`, usage RPC/quota |
| Support | Threads/inquiries/messages | Thread/inquiry management/escalation | Threads/inquiries/messages | `support_threads`, `support_messages`, `support_inquiries`, `support_inquiry_messages` |
| Loyalty/recurring | Loyalty, subscription, group purchase | Reports/operations | — | `gp_loyalty_ledger`, `users.loyalty_points`, `subscriptions`, `group_buys`, `group_buy_members` |
| Traceability | QR/batch detail | QR scan/admin trace | Scan flow where applicable | `batches`, `products`, supplier/store data; integrity helpers in shared package. |

## 9. Scripts, Docker, mobile và kiểm thử

| Nhóm | Các file/folder cần biết |
|---|---|
| Workspace | Root `package.json` khai báo workspaces `web-admin`, `web-client`, `web-shipper`, `packages/*`; `turbo.json` cache build/typecheck và chạy dev persistent. |
| Scripts local | `scripts/local/`, `scripts/dev-with-docker.mjs`, `scripts/web-mode.mjs`, `scripts/local-core.mjs`, `scripts/local-diagnose.mjs`, seed/copy helpers điều phối local Docker/services. |
| CI | `scripts/ci/` chứa migration gate, storage/quality/message audits, Docker parity, publish/deploy gates; `.github/workflows/ci.yml` là pipeline tổng. |
| Maintenance | `scripts/maintenance/`, `scripts/repo-maintenance.mjs`, `scripts/audit-unused.mjs` phục vụ kiểm kê/cleanup có guard; không phải runtime app. |
| Docker | `docker-compose.yml`, `docker-compose.three-tier.yml`, `docker-compose.ai.yml`; `docker/three-tier/` có gateway/services/schema bundle. Dùng `npm run update` chuẩn bị môi trường, `npm run dev` chạy dịch vụ đã tạo theo README. |
| Nginx | `nginx/` route web/API và health endpoint; production/dev topology phải đọc đúng compose file vì mapping ports khác nhau. |
| AI | `services/ai-assist/Dockerfile`, `requirements.txt`, `app/`, `tests/`; package `ai-core` là business logic gọi AI, FastAPI là service runtime tách. |
| PWA/TWA | Client và Shipper có `manifest.ts`, `PwaRegister.tsx`, install page, Android `assetlinks` route. `mobile/` hướng dẫn release; Flutter `customer_app`/`shipper_app` là skeleton cũ, không phải đường production hiện tại. |
| Tests | Root `tests/` có unit/static/integration/e2e/fixtures; app tests ở `web-client/tests`, `web-shipper/tests`, `web-shipper/e2e`; SQL tests ở `supabase/tests/database`; AI tests ở `services/ai-assist/tests`. |
| Build commands | `npm run dev`, `npm run web[:admin|:client|:shipper]`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm test`; các lệnh kiểm tra đầy đủ nằm ở root `package.json`. |

## 10. Environment và secrets

`README.md` xác định `.env.local` root là env dùng chung cho ba Next app; `.env` là fallback và Docker Compose env. OS/Vercel/CI env có ưu tiên cao hơn. Tên biến thường gặp: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server Admin), `SUPABASE_PASS`, `AUTH_HANDOFF_SECRET`, `AUTH_SESSION_SECRET`, URL từng portal, Sentry/BetterStack và AI URL/key. Không in/đưa secret vào tài liệu hoặc `NEXT_PUBLIC_*`; `.env` hiện diện trong workspace không đồng nghĩa được phép ghi giá trị của nó vào map.

## 11. Điểm cần kiểm tra và giới hạn của bản đồ

1. **Schema thực tế:** data dictionary này được dựng từ migration files trong repo; không phải introspection của Supabase hosted. Khi triển khai, đối chiếu remote migration history và catalog thực tế.
2. **Tenant cutover:** nullable `store_id` ở bảng legacy và `0010` diagnostics nghĩa là không thể kết luận isolation chỉ từ có cột/FK. Cần audit NULL/mismatch, API filters, role checks và RLS.
3. **DB types ứng dụng:** repo hiện dùng nhiều DTO/types theo domain; kiểm tra từng `*.types.ts` và route contract khi sửa schema. Không giả định một generated type file bao quát tất cả app.
4. **Auth:** README mô tả Supabase Auth ở stack tổng quát, còn migration/docs app có custom `gpc1` sessions và backend auth riêng. Xác minh từng portal flow trước khi thêm policy dựa `auth.uid()`.
5. **Function grants:** tạo RPC mới cần xác định quyền mặc định, `SECURITY DEFINER`, fixed `search_path`, revoke/grant và test role thật.
6. **Location/PII:** addresses, coordinates, `audit_logs` before/after, auth challenges và AI messages cần masking/retention/role checks phù hợp. Vị trí shipper chỉ giữ record mới nhất và được xóa khi trạng thái/assignment giao hàng đổi.
7. **Local vs hosted:** `supabase/config.toml`, Docker buckets, seed và migration gate không tự chứng minh hosted Storage/Auth/config đã tương đương. Hosted checks trong CI có thể chỉ read-only.
8. **Dynamic runtime:** Route handler, Next file conventions, realtime subscriptions, env flags và Docker compose có thể tạo hành vi không thấy từ cây thư mục. Trước khi đổi behavior, đọc route/component/module liên quan và test contract tương ứng.

## 12. Cách dùng file này khi bắt đầu công việc

1. Xác định portal/role và page URL ở mục 3.
2. Tìm handler trong `src/app/api/` rồi lần xuống `backend/core` để hiểu auth/store scope.
3. Theo module domain tới service/repository/types; kiểm tra shared package trước khi nhân bản logic.
4. Tìm bảng/RPC trong mục 6 và migration định nghĩa/đổi nó ở mục 7; mở SQL gốc để xem full FK, grants, triggers, indexes và CHECK constraints.
5. Tìm test tương ứng ở app/root/SQL test; xem script local/Docker trước khi khởi động hoặc thay schema.
6. Sau khi thêm migration, tạo version mới, cập nhật lock/manifest theo quy trình và không sửa migration đã phát hành.


### Docker Desktop project groups (2026-12-10)

- `greenplus-three-tier`: Catalog, shared/enterprise DBs, PostgREST, auth init, gateway, full-schema mirrors, future dynamic tenant containers.
- `greenplus-supabase-local`: Supabase CLI-managed stack.
- `greenplus-services`: web containers, Nginx, AI, pgAdmin, SeaweedFS.
- See `docs/DOCKER_LAYOUT.md`, `scripts/docker-layout.mjs` and `tests/docker-layout.test.mjs` for migration, ports and checks.


### Docker Multi-tenant canonical — 2026-12-10

Mục tiêu là hai backend thay thế độc lập: Supabase Online và Docker Multi-tenant; Supabase Local chỉ development/testing. Canonical hiện mới hoàn thành data-plane staging, chưa swap được toàn bộ 3 portal.

| File/path | Vai trò |
|---|---|
| `packages/supabase-shared/src/backend-provider.mjs` | Chọn backend rõ ràng, chặn cutover Docker chưa hoàn thiện. |
| `packages/supabase-shared/src/server-transport.mjs`, `readiness.mjs` | Server transport, kiểm tra DB readiness. |
| `docker/three-tier/compose.canonical.yaml` | Canonical Catalog REST, 3 data REST, gateway 4200. |
| `docker/three-tier/canonical/contract.mjs` | Fixed catalog routes: shared/public, shared/pro_a, shared/pro_b, enterprise_a/public, enterprise_b/public. |
| `docker/three-tier/canonical/sql.mjs` | Catalog registry và grants/RLS theo signed scope; SQL smoke rollback. |
| `docker/three-tier/canonical/gateway.mjs`, `Dockerfile` | Operator-only API; 21 read collections, 2 CRUD collections; không dùng online credentials. |
| `scripts/three-tier-canonical.mjs` | Plan/up/check/bind/suspend/smoke/cutover-check, local-only. |
| `tests/canonical-multitenant.test.mjs` | Gateway HTTP mock upstream, routing, JWT, negative tests và SQL contract. |
| `docs/DOCKER_MULTITENANT_SWAP.md` | Runbook và tiêu chí nghiệm thu swap. |
| `web-{admin,client,shipper}/src/app/api/ready/route.ts` | Backend readiness endpoints. |

Canonical databases: PostgreSQL 17 `full-shared-db`, `full-enterprise-a-db`, `full-enterprise-b-db`. Catalog metadata: `catalog-db/canonical_catalog.tenant_registry`. PG16 demo remains separate and is not the canonical runtime. Dynamic Pro/Enterprise canonical provisioning remains incomplete.

## Canonical Docker swap continuation (2026-12-10)

```text
docker/three-tier/
  compose.canonical.yaml          # PG17 canonical private REST + gateway, identity profile
  canonical/
    contract.mjs                  # Fixed and UUID-derived dynamic tenant routing
    sql.mjs                       # Scope-specific RLS / runtime smoke
    identity.mjs                  # gp_control roles, identity session + RBAC contract
    business.mjs                  # Narrow transactional action wrappers
    realtime.mjs                  # Transactional tenant outbox + cursor contract
    gateway.mjs                   # Operator, identity, scoped application pilot
    Dockerfile
  compose.storage.yaml            # greenplus-services, S3 8333 + media HTTP 8340
services/storage-gateway/
  Dockerfile
  server.mjs                     # Media HTTP/S3, public/private, signed uploads
  s3.mjs                         # S3 SigV4
packages/supabase-shared/src/
  canonical-client.mjs/.d.mts    # Explicit server-only identity / Admin / Client / Shipper pilot clients
  storage-provider.mjs/.d.mts     # Supabase vs SeaweedFS media provider
scripts/
  three-tier-canonical-dynamic.mjs # plan/provision/check/activate/resume
  three-tier-canonical-identity.mjs # identity plan/up/check
  three-tier-canonical-backup.mjs   # offline manifest, quiesced snapshot, isolated restore drill
  three-tier-canonical-runtime.mjs  # actual runtime gates, fail-closed
  three-tier-canonical.mjs          # parent operator commands
  three-tier-full-schema.mjs        # fixed + dynamic migration transforms
  docker-ops.mjs                    # local service secret setup, group lifecycle
tests/canonical-swap-continuation.test.mjs
```

Canonical tenant resources stay in `greenplus-three-tier` (Catalog PG16 remains separate from PG17 application data). SeaweedFS and its HTTP adapter stay in `greenplus-services`; no host ports are published for dynamic tenants or the identity REST service. Supabase Local remains independent. Full swap remains blocked; consult `docs/DOCKER_MULTITENANT_SWAP.md` continuation status.

### Next swap integration (2026-12-10)

```text
packages/supabase-shared/src/
  identity-db.mjs/.d.mts        # Server-only identity backend selector
  canonical-request.mjs/.d.mts  # Existing portal request -> explicit tenant action
  canonical-sse.mjs/.d.mts      # Store-bound resumable SSE from outbox
web-admin/backend/core/identity-db.ts
web-client/backend/core/identity-db.ts
web-shipper/src/server/identity-db.ts
scripts/
  three-tier-canonical-media-transfer.mjs # public-only Online -> SeaweedFS copy/verify
  three-tier-canonical-source-export.mjs  # read-only 54-table Online export/inventory
tests/canonical-portal-transfer.test.mjs
```

The existing Admin activity stream and four Client/Shipper business route methods have explicit canonical branches. Data projection, other portal repositories, browser/full container runtime and reverse transfer are pending. See the latest continuation in `docs/DOCKER_MULTITENANT_SWAP.md`.

### Canonical Admin catalog and isolated source rehearsal (2026-12-10)

| File | Responsibility |
|---|---|
| `packages/supabase-shared/src/canonical-catalog.mjs` + `.d.mts` | Server-only session-scoped catalog route adapter, explicit store, bounded pagination, DTO mapping, Product/Category validation; no fallback; DELETE blocked. |
| `web-admin/src/app/api/products/route.ts`, `products/[productId]/route.ts` | Select canonical GET/POST/PUT/PATCH or unchanged Online/Local handler. Docker DELETE blocked. |
| `web-admin/src/app/api/categories/route.ts`, `categories/[categoryId]/route.ts` | Select canonical GET/POST/PUT or unchanged Online/Local handler. Docker DELETE blocked. |
| `scripts/three-tier-canonical-source-rehearsal.mjs` | Verify source export, scratch PG17 migration/import, constraint/FK and row multiset verification, rollback, no live writes. |
| `scripts/three-tier-canonical.mjs` | Dispatch `canonical rehearsal plan/run`. |
| `tests/canonical-final-round.test.mjs` | 10 Node tests for DTO, scope, fail-closed delete, category counts, gateway mock and SQL generator. |

Full application gate is unchanged. Category counts require products.read, category name check is not certified atomic, scratch database runtime and projection into tenant scopes remain unverified.
