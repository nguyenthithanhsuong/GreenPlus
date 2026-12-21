# GreenPlus — Catalog DB and online demo (after Phase 2 / hotfix / remove Neon)

## Scope and limits
- A separate persistent PG16 `greenplus_catalog` database is the sole runtime routing authority for the existing **PG16 demo gateway**. `demo_stores` remains a local FK/legacy compatibility table. The PG17 canonical schema mirror (25 migrations, 54 tables) remains DDL-only and is not the gateway business data plane.
- Existing data preserved; first catalog init imports legacy metadata exactly once. Back up catalog and all three business DBs together before upgrades. If legacy exclusive slots conflict, bootstrap fails, do not delete volumes or silently reassign.
- Regular shares public; Pro has pre-created pro_a/pro_b schemas; Enterprise has pre-created enterprise_a/enterprise_b databases in separate containers. Two exclusive slots each. No dynamic unlimited DB/schema creation, no live tenant data migration or post-cutover rollback. Offboarding retains data and does not free a slot. A failed provisioning stays FAILED (or PROVISIONING if catalog unavailable), no automatic retry or reuse. Operator investigation required. Imported legacy rows are marked ACTIVE based on prior registry; not a new full data integrity certification.
- Admin proxy retains existing role checks. Gateway credential is a trusted server/operator credential, not a user identity. All REST/DB endpoints private; RLS on 36 selected PG16 business tables enforces the internal x-gp-tenant header. Existing SECURITY DEFINER commerce RPCs still rely on their explicit store predicates + gateway; no claim of end-user RLS for all 54 tables, Storage/Realtime parity, or production-ready isolation. Network limits and per-process throttle are not distributed quotas. Lifecycle affects new lookups, not requests already in flight. No automatic cross-tier fallback.
- No changes to Supabase migrations, business FE overhaul, Neon or production data. Existing Supabase Local needs a clean migration run if prior schema/history is inconsistent; do not reset if local data must be retained.

## Local rollout (Windows PowerShell)
Stop any existing public tunnel before upgrading. Apply ZIP only after baseline including hotfix and remove Neon; review overlaps. Back up existing Docker DBs/volumes. From repository root:

```powershell
npm run update
npm run docker:check
node scripts/three-tier-catalog.mjs list
node scripts/three-tier-catalog.mjs versions
```

`up` applies existing PG16 002–005, checks PG17 full mirror, applies new PG16 RLS, checks readiness, records verified scope versions. `check` verifies without SQL mutation. Check Docker health / service logs if an init step fails. A passing Node test is not a passing database test.

Run actual role-based SQL negative test (test data Regular A/B must exist; no persistent writes):

```powershell
Get-Content -Raw .\docker\three-tier\sql\catalog\verify-rls.sql | docker compose --project-directory docker/three-tier exec -T shared-db psql -X -v ON_ERROR_STOP=1 -U postgres -d greenplus_demo
```

The script runs under `web_anon`, verifies missing tenant context yields zero rows, A and B isolation, and denies a cross-tenant INSERT. It ends with ROLLBACK. It covers legacy demo_products only; further tests required for other tables/RPCs.

Create a demo store of each tier in Web Admin's existing Docker mode (do not create a second Pro/Enterprise tenant if the slots are already used). Use `list` to see UUID. On demo data only:

```powershell
node scripts/three-tier-catalog.mjs suspend TENANT_UUID
node scripts/three-tier-catalog.mjs resume TENANT_UUID
# optional terminal state; retains data and cannot resume:
node scripts/three-tier-catalog.mjs offboard TENANT_UUID --retain-data
```

Suspended tenant is hidden from `/stores` and blocked from subsequent business requests. Admin UI may require refresh. Catalog operator controls are CLI, not a new frontend screen. Check `catalog_events` for transitions. `versions` records last verified 005+RLS by scope, not a live drift scanner or PG17 version.

## DB management outside Web Admin
Use Supabase Studio for Supabase Local, pgAdmin for PostgreSQL in Docker. They are separate tools. Supabase Local Studio at http://127.0.0.1:54323 only after successful local start. Do not expose either UI externally.

```powershell
$env:GP_DB_ADMIN_EMAIL = "local-admin@example.com"
$env:GP_DB_ADMIN_PASSWORD = node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
# Save generated password in password manager before closing terminal; never commit it.
docker volume create greenplus-three-tier_db_admin_data
docker compose --project-directory docker/three-tier -f docker/three-tier/compose.db-admin.yaml --profile db-admin up -d db-admin
```

Open http://127.0.0.1:5055. Initial account is environment above; existing volume keeps initial account. Add servers manually; Docker password is DEMO_POSTGRES_PASSWORD from docker/three-tier/.env. Use postgres only for local inspection/administration, not as application login or RLS test identity. Set host and maintenance DB:

| Host | DB | Port |
|---|---|---|
| catalog-db | greenplus_catalog | 5432 |
| shared-db | greenplus_demo | 5432 |
| enterprise-a-db | enterprise_a | 5432 |
| enterprise-b-db | enterprise_b | 5432 |
| full-shared-db | greenplus_full_shared | 5432 |
| full-enterprise-a-db | greenplus_full_enterprise_a | 5432 |
| full-enterprise-b-db | greenplus_full_enterprise_b | 5432 |

Full-schema hosts only available if full mirror running. Supabase Local can also be registered using host.docker.internal:54322, database/user postgres, actual local password, if host connectivity allows it; otherwise use Studio. Do not weaken firewall or publish DB ports to solve connectivity. Avoid saving database admin passwords in a shared browser or exporting them in server JSON.

## Online — Cloudflare Named Tunnel (requires domain on Cloudflare + account)
1. Install cloudflared on Docker host, create named tunnel in Cloudflare Zero Trust > Networks > Connectors > Cloudflare Tunnels. Install/run connector via dashboard command, never paste token into Git.
2. Create self-hosted Access application for the exact hostname (e.g. docker-gateway.<your-domain>). Create service token, choose Service Auth policy Include only that token. No Bypass rule. Publish hostname to `http://127.0.0.1:4100` only (cloudflared on host). Use HTTPS public side. Bypass cache for this hostname. Never route Studio 54323, pgAdmin 5055, DB or PostgREST.
3. Set these **server-only** variables in Admin Vercel project (not NEXT_PUBLIC), then redeploy:

```dotenv
GREENPLUS_TENANCY_DEMO=true
GREENPLUS_DOCKER_REMOTE_ENABLED=true
GREENPLUS_DOCKER_GATEWAY_URL=https://docker-gateway.YOUR_DOMAIN
GREENPLUS_DOCKER_GATEWAY_HOST=docker-gateway.YOUR_DOMAIN
GREENPLUS_DOCKER_GATEWAY_KEY=VALUE_FROM_DEMO_GATEWAY_KEY
GREENPLUS_DOCKER_ACCESS_CLIENT_ID=YOUR_ACCESS_CLIENT_ID
GREENPLUS_DOCKER_ACCESS_CLIENT_SECRET=YOUR_ACCESS_CLIENT_SECRET
```

4. To verify remotely from a separate machine, save the seven values in a private env file outside repo and run `node --env-file=F:/GreenPlusData/remote-docker.env scripts/three-tier-remote-check.mjs`. It requires active stores in each tier; no remote mutations, no credentials logged. Check real Web Admin Vercel Docker mode too. Service token / gateway key errors must fail closed. Host off or Docker off means demo unavailable; Supabase core is separate. Use VPS if 24/7 required.
5. Keep public tunnel disabled until role-based DB tests and runtime isolation pass. Demo only, no production customer/financial data. Revoke service token and disable route after presentation if not needed.

Official references: https://developers.cloudflare.com/tunnel/get-started/ ; https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/ ; https://supabase.com/docs/guides/local-development ; https://www.pgadmin.org/docs/pgadmin4/latest/container_deployment.html .
