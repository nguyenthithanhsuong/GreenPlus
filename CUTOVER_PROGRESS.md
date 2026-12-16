# GreenPlus Docker Cutover Progress

Last updated: 2026-12-17 (Phase 2A verified)

## 1. Phase 1 & Phase 2A Fixes Applied & Verified

1. **Provider-aware Admin tenant scope (`web-admin/backend/core/tenant-request.ts`) & repositories**:
   - `resolveTenantScope` uses `controlPlaneDb()` with `gp_admin_auth` cookie and `Authorization: Bearer` fallback.
   - `UserManagementRepository`, `StoresManagementRepository`, and `RoleManagementRepository` resolve `controlPlaneDb()` dynamically per call.
   - `stores`, `stores/[storeId]`, `roles/permissions`, `audit`, and `platform/dashboard/stores` preserve `401`/`403`/`503` `AppError` statuses instead of crashing with `500`/`401`.
2. **Activity Stream SSE (`/api/activity/stream`)**:
   - Verified `200 text/event-stream` for platform Admin (multi-store) and Managers (own store), `403` for cross-tenant Manager `gp_current_store`, and `401` unauthenticated.
3. **Canonical Portal Tenant Transport (`/v1/portal/` + `AsyncLocalStorage`)**:
   - Created `docker/three-tier/canonical/portal.mjs` (`PORTAL_ROLE = greenplus_canonical_portal`, `PORTAL_TABLES`, `portalAuthorize`, `portalJwt`, `portalSql`) with PostgreSQL 17 `AS RESTRICTIVE FOR ALL` RLS pinned to `(store_id, schema, database_key)` and column-restricted `users` select (excluding `password`, `mfa_secret`, `mfa_last_step`, `google_subject`, `self_locked`).
   - Wired `/v1/portal/tenants/:storeId/rest/v1/:table` into `docker/three-tier/canonical/gateway.mjs`, `sql.mjs`, `Dockerfile`, and `packages/supabase-shared/src/canonical-client.mjs` (`createCanonicalPortalFetch`), keeping `assertSupabaseOnlineBackend()` and `/v1/tenants/` / `/v1/app/` / `/v1/public/` contracts intact.
   - Applied updated `dataSql` + `smokeSql` across fixed targets (`shared/public`, `shared/pro_a`, `shared/pro_b`, `enterprise_a/public`, `enterprise_b/public`), upgraded & activated dynamic Pro (`c33ea2dc-aa3c-471e-bc22-1c8f668b06f3`) and Enterprise (`92552297-27fe-4ec6-b06d-d3970472bd18`) tenants, and rebuilt `canonical-gateway`.
   - Wired `AsyncLocalStorage` `PortalRequestContext` in `web-admin/backend/core/tenant-store.ts`, `web-admin/backend/core/portal-tenant-db.ts`, `web-admin/backend/core/supabase.ts` (`supabaseServer` Docker branch), and `web-admin/src/lib/with-sentry.ts`.
   - Migrated cross-store / non-`withSentry` routes (`/api/platform/dashboard`, `/api/platform/dashboard/stores`, `/api/platform/suppliers/[supplierId]/review`, `/api/audit`, `/api/settings/shipping`, `/api/ai/health`, `/api/greencreators*`, `/api/batches/[batchId]/integrity`) and added default 1-store Manager/Employee fallback in `resolveSelectedStoreId`, `canonicalCatalogRoute`, and `StoreSwitcher.tsx`.

## 2. Verified Commands & Exit Codes

- `node --test tests/backend-provider.test.mjs tests/canonical-multitenant.test.mjs tests/canonical-swap-continuation.test.mjs tests/canonical-client-commerce.test.mjs tests/canonical-portal-tenant.test.mjs` -> exit `0` (44/44 pass).
- `npm run typecheck -w web-admin` -> exit `0`.
- `node tests/e2e/admin-docker-probe.mjs` (`admin`, `regular`, `pro`, `enterprise`) -> exit `0` (all `200`/`403`/`401` & user non-leakage checks pass).

## 3. Verified Admin Menu GET Probe Matrix (Docker Mode)

| Route | Admin (with store) | Regular Manager (with store) | Regular Manager (no cookie) | Admin (no store) |
|---|---|---|---|---|
| `/api/products` | `200 (items:1)` | `200 (items:1)` | `200 (items:1)` | — |
| `/api/categories` | `200 (items:1)` | `200 (items:1)` | `200 (items:1)` | — |
| `/api/orders` | `200 (items:23)` | `200 (items:23)` | `200 (items:23)` | — |
| `/api/deliveries` | `200 (items:10)` | `200 (items:10)` | `200 (items:10)` | — |
| `/api/deliveries/shippers` | `200 (items:1)` | `200 (items:1)` | — | — |
| `/api/platform/dashboard` | `200` | `403` | — | `200` |
| `/api/platform/dashboard/stores?storeId=...` | `200 (stats:ok)` | `403` | — | — |
| `/api/suppliers` | `200 (items:1)` | `200 (items:1)` | `200 (items:1)` | — |
| `/api/batches` | `200 (items:1)` | `200 (items:1)` | `200 (items:1)` | — |
| `/api/inventory` | `200 (items:1)` | `200 (items:1)` | `200 (items:1)` | — |
| `/api/inventory/transactions` | `200 (items:5)` | `200 (items:5)` | — | — |
| `/api/prices` | `200 (items:1)` | `200 (items:1)` | `200 (items:1)` | — |
| `/api/complaints` | `200 (items:0)` | `200 (items:0)` | `200 (items:0)` | — |
| `/api/greencreators` | `200 (items:0)` | `200 (items:0)` | — | `200 (items:0)` |
| `/api/reports/financial` | `200 (summary:ok)` | `200 (summary:ok)` | `200 (summary:ok)` | — |
| `/api/audit` | `200 (items:20)` | `200 (items:20)` | `200 (items:20)` | `200 (items:20)` |
| `/api/settings/shipping` | `200` | `200` | `200` | — |
| `/api/settings/storage-mode` | `200` | `403` | — | — |
| `/api/ai/health` | `200 (ready)` | `403` | — | `200 (ready)` |

- Cross-tenant negative checks: `regular` manager sending `x-greenplus-store-id: <enterpriseStoreId>` on `/api/suppliers` and `/api/batches` returned `403 (Store access denied)`.
- Remaining defect found in Step 4 probe: `/api/ai/knowledge`, `/api/ai/dashboard`, `/api/ai/alerts`, `/api/ai/suggestions`, `/api/ai/promotions`, and `/api/support/threads` returned `401 (Unauthorized)` because `context.enterWith(...)` inside `await requireAiActor(...)` does not propagate outwards to the caller's outer async continuation frame (needs a `runWithAiActor` / `context.run` wrapper or `withSentry` on those routes).

## 4. Next Concrete Action

Phase 2B:
1. Fix `/api/ai/*` and `/api/support/*` ALS propagation (`runAiScope` / `withSentry`), plus verify `ai-assist` container inference.
2. Verify & fix control-plane store/user/role mutations in Docker mode (including store provisioning/status/update and user/role/membership mutations + projection sync if needed).
3. Exercise Admin UI in browser (`/settings/stores`, `/users`, `/roles`, `/dashboard`, etc.), audit Client & Shipper routes, verify Storage/Realtime/Studio/AI, run Online regression, and run full cross-portal E2E (`docker-full-cutover.spec.ts`).
