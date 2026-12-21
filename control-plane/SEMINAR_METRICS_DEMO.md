# GreenPlus — live demo metrics, tenant throttle & bounded contention experiment
Apply after Hosted Demo changes-only. Disposable local demo data only. No public load test, real payments or destructive commands. Production cutover remains NO GO.

## 1. Prepare and deploy the patch
At repo root in PowerShell:
```powershell
node --test tests/catalog-pressure.test.mjs tests/platform-observability.test.mjs tests/control-plane-operator.test.mjs tests/control-plane-preview.test.mjs
npm run typecheck
npm run build
npm run docker:check
```
The archive is not a full repo. Reconcile any locally edited files before overwriting. No migration or volume changes. Hosted Demo mode already uses the shared Control Plane without mode flags.

## 2. Configure the real local catalog quota
Stop all unrelated/demo traffic temporarily, use only disposable tenants and prepare a backup. The limiter defaults to disabled (0); for the seminar set **6 requests per 60 s per tenant**. The gateway validates config (0–1200). The intentionally small limit is for the controlled lab, not a recommended deployment quota. Only the verified public catalog GET RPC path is throttled, after active tenant lookup and input validation; it is not a global DoS defense, distributed token bucket, or per-tenant DB CPU quota.

Run as shell commands (not a new dotenv):
```powershell
$env:GREENPLUS_DEMO_CATALOG_RPM = "6"
docker compose --project-directory docker/three-tier --env-file docker/three-tier/.env -f docker/three-tier/compose.yaml -f docker/three-tier/compose.full-schema.yaml -f docker/three-tier/compose.canonical.yaml --profile full-schema --profile canonical up -d --no-deps --build canonical-gateway
Invoke-RestMethod http://127.0.0.1:4200/health
```
The command recreates only the Gateway; no volumes or data removed. Do not run against another Docker context. Wait for healthy and check identity readiness. A new process resets in-memory counters.

Restart the **provisioner terminal**, not the database. It needs the generated host credentials plus root .env's independent control settings:
```powershell
node --env-file=docker/three-tier/.env scripts/canonical-provision-service.mjs
```
Keep the separate `npm run docker:bridge` and tunnel running. Verify Vercel has correct bridge and identity credentials; redeploy web-admin after merging the updated UI. Admin remains authenticated by independent Global Admin + verified TOTP. Open `/control?section=metrics`.

For a local-only UI rehearsal, if desired, launch a separate Admin process with the prior optional local rehearsal mode and independent control settings; leave the ordinary local fixed-mode process separate. Do not add a hosted preview mode variable back.

## 3. Read real metrics
| Section | What to show | Meaning / boundary |
|---|---|---|
| /control | Supabase and Docker lists | independent provider connection checks, names, status |
| store detail | schema, database, PG version, migration, row counts, schema size | shared sizes cannot be attributed to A only |
| /control?section=metrics | CPU, RAM, Net/Block I/O, PIDs, health | current Docker stats snapshot; 40 running containers max per page |
| same page | catalog/fixed/shared/dynamic DB, sessions, active queries, commits/rollbacks, cache hits/reads, temp bytes, deadlocks | database-wide cumulative counters from pg_stat_database, not per-tenant IOPS or CPU |
| same page | catalog pressure | active 60-second in-memory per-tenant windows: accepted, 429, 5xx, p95 admitted RPC elapsed time, samples |
| /control?section=services | Sentry, Better Stack, AI, Storage, Control/Supabase | service checks; log ingestion/model inference only when separately verified |
| /audit | business audit | role/store scoped; polling, not guaranteed database push |

Metrics are refreshed every 15 seconds when visible; no history persistence. Fixed databases are always included, dynamic Enterprise databases and resource inventory use the tenant page selector. For very large fleets, proper centralized Prometheus/exporter/retention is future work. PostgreSQL max_connections is cluster-wide; do not interpret per-DB connections as whole-instance utilization. The warning appears on a tenant that exceeded the configured catalog quota. This flags pressure, **not proof another tenant was affected**.

## 4. Bounded tenant quota demonstration (Slide 13)
Choose two existing **ACTIVE disposable Basic tenants** in the same shared database. From host, verify names/UUID/tier in Admin. Do not use real customer stores.
```powershell
docker exec greenplus-three-tier-catalog-db-1 psql -U postgres -d greenplus_catalog -c "SELECT store_id,tier,slot,status FROM canonical_catalog.tenant_registry WHERE status='ACTIVE' ORDER BY tier,store_id;"
```
Open Admin Metrics in a visible browser tab. Ensure no concurrent catalog load has used A/B's initial window. Run with their actual UUIDs:
```powershell
node scripts/demo-catalog-pressure.mjs <A_UUID> <B_UUID> --confirm-demo
```
This fixed-target script reads only loopback 4200, gets generated keys without printing them, probes only catalog products limit 1, sends at most 15 GETs plus two private snapshots, no more than two concurrent requests and no retries. It stops on an unexpected status; HTTP 429 is deliberate rejection. Expected: A exceeds six requests in its window, B's three during-load requests succeed. Compare terminal status/p95 and Admin accepted/rejected/warning. If a time window rollover or other user traffic invalidates the run, report INCONCLUSIVE; wait for the window to clear before retrying once. Do not increase request rate to force an effect.

## 5. Controlled shared/dedicated database pressure comparison (optional)
```powershell
node scripts/demo-shared-db-pressure.mjs --confirm-demo
```
This script targets only two fixed owned local Docker database containers, requires local Docker context, verifies running ownership labels, runs synthetic read-only queries with 1.5 s statement timeout and no table writes. One small worker and one probe at a time. It compares mean query execution times (3 baseline / 2 concurrent samples). It does not emulate authenticated tenant traffic or prove exact overlap, and dedicated containers may share a physical host. Watch DB/container snapshots; if latency difference is not visible, conclude that the experiment is inconclusive and report real measurements, not a fabricated performance improvement. CPU/I/O isolation, sustainable throughput and p99 need proper dedicated staging benchmark and larger sample; this script is deliberately not a stress/DoS tool.

## 6. Suggested full showcase after the video
1. Catalog and three storage models: Basic A/B shared public, Pro separate schema, Enterprise database. Record actual mapping and version.
2. Authentication & access scope: business accounts for their provider; Global Admin uses independent email/password authentication. Try unauthorized Store B access from A via normal app/API and check response/body; no credential manipulation.
3. Request routing: confirm /api/ready, X-GreenPlus-Provider and routing version. Pause/drain/activate healthy target; no dual write, migration or silent failover. If tunnel stops, independent control remains accessible; present actual unavailable status.
4. Database isolation: in separate local fixed mode use dummy product/order and verify actual DB scope and deny wrong tenant. Stop writers before routing/maintenance; do not use postgres readback as RLS proof.
5. Monitoring, audit and service tests. Display real CPU/RAM/I/O, DB connection counters, store scope, audit, AI mode, Sentry dashboard, Better Stack explicit synthetic log.
6. Quota and noisy-neighbor experiment as above. Explain distinction between actual resource contention and enforced request quota.
7. Migration/version: backup target disposable tenant and stop all writers; enable host operator only for this demo; pause/drain, suspend, upgrade, verify ledger and activate only if healthy. No-op/verify allowed; schema migration != PostgreSQL major upgrade or moving between providers.
8. Pooling and lifecycle: explain session/transaction pool and context isolation conceptually. Current patch does not implement PgBouncer dashboard, CDC tier migration, physical CPU guarantees or production workload certification.
9. Record results as PASS/FAIL/NOT RUN, expected vs actual, status and checkedAt. Do not infer tenant CPU from shared DB size. If actual connection fails, explain and return to local fixed demo.

## 7. Return to ordinary local settings
After load demo, recreate gateway with quota disabled:
```powershell
$env:GREENPLUS_DEMO_CATALOG_RPM = "0"
docker compose --project-directory docker/three-tier --env-file docker/three-tier/.env -f docker/three-tier/compose.yaml -f docker/three-tier/compose.full-schema.yaml -f docker/three-tier/compose.canonical.yaml --profile full-schema --profile canonical up -d --no-deps canonical-gateway
Remove-Item Env:GREENPLUS_DEMO_CATALOG_RPM -ErrorAction SilentlyContinue
```
If operator flag was enabled for maintenance, disable on local host and restart provisioner. Verify readiness. Never delete leases while live work may be running.

## Evidence
53 focused/regression assertions passed locally in this review environment. One test uses an ephemeral real HTTP gateway with mocked upstream (not real PG); SQL and Docker host ownership are contract-tested. CI static passed. Real Docker DB forwarding, actual Vercel UI/auth, full typecheck/build and real load runs were not performed here. Source snapshot lacks Git metadata for release validator. No production certification.
