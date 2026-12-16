# GreenPlus — Docker 3-tier sandbox (separate from production)

This is an **actual Docker/PostgreSQL data isolation experiment within the GreenPlus repository**, exposed to the **existing Web Admin** through a dedicated admin-only sandbox screen. It does **not** replace or migrate the production product/order/checkout APIs. Online Supabase remains unchanged by these files.

## Local setup

1. Install Docker Desktop, Node.js/npm and Git. Start Docker Desktop.
2. Run `node scripts/three-tier-docker.mjs init` from the repository root. This creates `docker/three-tier/.env` on a fresh sandbox or adds **only** `DEMO_POSTGREST_PASSWORD` to an existing .env; it does not rotate pre-existing DB/gateway keys. The gateway publishes _only_ on `127.0.0.1:4100`, and PostgREST/PostgreSQL are internal to Docker.
3. From the repository root, run `npm run docker:tier` followed by `npm run docker:check`. This prepares only the three-tier Docker data services; it does not start Supabase Local. The wrapper validates that Compose passes the full shell script as a **single** argument to each auth initializer before startup, then enforces low-privilege role checks and tenant smoke checks.
4. Verify `curl http://127.0.0.1:4100/health` (PowerShell: `Invoke-RestMethod http://127.0.0.1:4100/health`).
5. Keep Supabase Online credentials in the root `.env`. Configure the shared **root `.env.local`** with the Docker demo settings below; the gateway key stays local and is never sent to Supabase.

```dotenv
GREENPLUS_TENANCY_DEMO=true
NEXT_PUBLIC_GREENPLUS_TENANCY_DEMO=true
GREENPLUS_DOCKER_GATEWAY_URL=http://127.0.0.1:4100
GREENPLUS_DOCKER_GATEWAY_KEY=<copy-secret-from-docker/three-tier/.env>
```

6. Run `npm install` / `npm ci` from the root (after merging lockfile changes), then `npm run dev`. The web portals use Supabase Online for sign-in and application data while the three-tier demo remains on local Docker. Sign in as an existing **Admin**, then visit `http://localhost:3000/settings/stores` and select **Docker 3-tier demo**. You may also navigate to `/settings/tenant-demo`.

## Repairing one-shot PostgREST auth (no volume deletion)

If `shared-rest-auth`, `enterprise-a-rest-auth`, or `enterprise-b-rest-auth` exits with code 2, check the `command` block in `compose.yaml`: `entrypoint: ["/bin/sh", "-ec"]` requires a **single-item list command** containing the full `psql` command. Using a folded scalar instead allows Docker Compose to split the arguments; `sh -ec` then runs only `psql` without connection parameters. The wrapper validates the resolved Compose JSON and captures redacted auth logs on startup failure.

```powershell
# From root; keeps existing .env, database volumes and all tenant rows
npm run update
if ($LASTEXITCODE -ne 0) { throw "Docker bootstrap failed; read auth diagnostics above" }
npm run docker:check
if ($LASTEXITCODE -ne 0) { throw "Docker verification failed" }
```

To inspect the one-shot logs manually (no credentials required in the command), run `docker compose --project-directory docker/three-tier logs --tail=50 shared-rest-auth enterprise-a-rest-auth enterprise-b-rest-auth`. **Do not upload unredacted logs if they contain credentials**. The Docker SQL commerce tests can pass even when these auth jobs fail, because the SQL tests connect directly as PostgreSQL admin; only `docker:check` validates the full gateway/PostgREST startup.

## Isolation

- Regular: two seeded stores share `shared-db.public.demo_products`, separated by `store_id`.
- Pro: new tenants occupy the pre-created `pro_a.products` or `pro_b.products` schemas, in `shared-db`.
- Enterprise: new tenants occupy the independent `enterprise-a-db` and `enterprise-b-db` PostgreSQL containers (separate volumes).
- All tier destination names come from a fixed allowlist. The browser cannot specify a schema or database hostname.
- The Admin route requires existing Admin authentication and `GREENPLUS_TENANCY_DEMO=true`. It only accepts loopback Docker endpoints. The gateway requires `x-demo-gateway-key` and has no public database ports.

Try creating a Regular, Pro and Enterprise tenant. This demo uses a bounded pool of two Pro schema slots and two Enterprise database slots. A production allocator would provision databases/schemas dynamically and transactionally.

```powershell
$h = @{ 'x-demo-gateway-key' = '<your-demo-gateway-key>' }
Invoke-RestMethod 'http://127.0.0.1:4100/stores' -Headers $h
# After creating a tenant, copy its store_id from the Admin demo page:
Invoke-RestMethod 'http://127.0.0.1:4100/stores/<store-uuid>/products' -Headers $h
```

To stop without destroying named volumes: `docker compose down`. **Do not use `down -v` unless intentionally resetting the demo.** Changes to SQL initialization scripts are applied only to fresh databases and require explicit migration thereafter.

**Caution:** PostgREST now connects using a non-superuser role, but its `web_anon` grants are demonstration-only and lack production-grade user identity, tenant-specific roles, provisioning transactions, read/write feature coverage and deployment topology. Do not publish the gateway on the public internet or point Vercel at a laptop. This is not a replacement for existing checkout/payment/order behavior.

## Commerce-compatible Product/Category slice (SQL 002)

`sql/shared/002_product_category_slice.sql` and matching Enterprise scripts add the **minimal Product/Category columns expected by the Phase 1 PostgREST adapter**. Regular uses `public.products` and `public.categories`; Pro uses the same table names inside `pro_a` or `pro_b`; Enterprise uses the same tables in each dedicated database. `demo_products` and legacy `products.price` remain for the existing demo gateway. No Supabase migration is created or run.

For **fresh** Docker data volumes, initdb applies SQL `001` and `002` in filename order. For **existing named volumes**, PostgreSQL does *not* rerun initialization scripts. First back up the sandbox volumes, start the containers, then apply `002` explicitly from `docker/three-tier`:

```powershell
# Run after a backup, in docker/three-tier
# No 'down -v' is needed; SQL 002 uses a transaction and is repeatable.
docker compose exec -T shared-db psql -X -v ON_ERROR_STOP=1 -U postgres -d greenplus_demo -f /docker-entrypoint-initdb.d/002_product_category_slice.sql
docker compose exec -T enterprise-a-db psql -X -v ON_ERROR_STOP=1 -U postgres -d enterprise_a -f /docker-entrypoint-initdb.d/002_product_category_slice.sql
docker compose exec -T enterprise-b-db psql -X -v ON_ERROR_STOP=1 -U postgres -d enterprise_b -f /docker-entrypoint-initdb.d/002_product_category_slice.sql
docker compose restart shared-rest enterprise-a-rest enterprise-b-rest
```

From the repository root, use `node scripts/test-three-tier-commerce.mjs` for the **static contract** (no database) and `node scripts/test-three-tier-commerce.mjs` for the **live disposable SQL probes**. The live probe runs one transaction per schema/database and ends it with `ROLLBACK`. It verifies scoped queries and that a product cannot reference another store's category; it does not certify database RLS or JWT-role isolation.

**Not a production cutover:** Docker PostgREST still runs behind the separate demonstration gateway with demo-only privileges, not tenant-authenticated PostgreSQL roles. Existing `0015` registry entries, production PostgREST authentication, row-level security, tenant-specific credential permissions, migration parity for orders/inventory, and live cross-tenant checks are prerequisites before setting `GREENPLUS_TENANT_DATA_READ_PRODUCTS=true`. Do **not** point the Admin adapter at the demo PostgREST services or expose those services publicly merely because SQL `002` exists.

## Docker SQL 005 — RBAC, Audit Log, ảnh khuyến mãi

Docker sandbox có migration **005** tương đương một phần chức năng của Supabase **0019**, với quyền và trigger tương ứng các bảng thực sự có trong Docker. SQL chạy ở cả năm storage scopes nhưng **không** chuyển sản phẩm sang Docker production. Backup rồi áp dụng bằng `node scripts/repair-three-tier-parity.mjs`; xác minh `node scripts/repair-three-tier-parity.mjs --check` và kiểm thử rollback `node scripts/test-three-tier-parity.mjs`. Khi dùng `npm run update`, SQL 005 cũng được áp dụng sau SQL 002–004 trên các volume cũ. Đọc [MIGRATION_005_RBAC_AUDIT_GUIDE.md](MIGRATION_005_RBAC_AUDIT_GUIDE.md) để có lệnh PowerShell backup ba database và ranh giới parity.

## CI / full parity status (17/11/2026)

Use `npm run docker:stores` to list **actual** tenants, their tier, slots, and database/schema destinations. Use `npm run docker:audit` to compare the five Docker scopes against all 54 Supabase public tables (including new general-support tables). `node scripts/ci/three-tier-parity-audit.mjs --require-full-parity` intentionally blocks production cutover while Docker lacks Supabase-authenticated API, Storage, RLS, Realtime and all migration parity.

Database RAM/logging limits and volume ownership labels are declared in `compose.yaml`; the data volumes are not reset by this update. The canonical seed tier map is `scripts/ci/three-tier-contract.json`. For migration safety, Storage checks, GitHub CI and required steps towards full parity, see `README.md` at the repository root and the bundled Docker guides.


## Canonical migration mirror (0001–0019) on PG17

To mirror **all** Supabase application SQL migrations without touching existing PG16 volumes, run `npm run docker:full-plan`, then `npm run update`, then `npm run docker:full-check`. The up command now provisions separate PostgreSQL 17 containers and applies 25 canonical source migrations to five tier scopes. Use `npm run docker:full-check` to verify all five PostgreSQL 17 scopes. This does not implement Auth, Storage, Realtime service or application API cutover.

## Fresh canonical Docker demo tenants

For a clean, independent Docker setup with no Supabase data import, run `npm run docker -- canonical demo plan`, then `npm run docker -- canonical demo seed --apply`. The seed creates synthetic Regular, Pro and Enterprise tenants, local portal accounts, sample catalog/inventory/prices, and a COD-ready cart. Random account passwords are written only to the ignored `docker/three-tier/demo-credentials.json`; keep that file private. To smoke the currently implemented Docker paths, run `npm run docker -- canonical demo check --apply`; it creates one COD demo order per tier and sets each demo shipper available. This does not copy data from or write to Supabase Online, and it does not certify full portal parity or unblock `npm run dev` in Docker mode yet.
