# GREENPLUS V2.0 — FUNCTIONAL DUAL-BACKEND CUTOVER, HOSTED CONNECTIVITY, TIER MANAGEMENT AND SOURCE MAP

## EXECUTION CONTRACT — 2026-12-17 (LATEST USER REQUIREMENTS; takes precedence over every older execution/test instruction)

The user needs a **functional application and verifiable business workflows**, not a heavyweight certification exercise. Continue the current GreenPlus V2 worktree after the quota interruption. Do not undo previous work. The historical requirements and A01–A25 below are preserved; add A26–A33 below. This section changes the test strategy and execution order, not the security or business requirements. If an older section asks for repeated full E2E, full builds, broad scans, or a complete suite after each patch, follow the bounded functional approach here instead. Never call untested features PASS. Do not spend the entire session writing plans or documentation.

### 0. Order of work and resource budget

1. Read `CUTOVER_PROGRESS.md`, current Git status/diff, root package scripts, existing `file_system_map.md` (locate case-insensitively), actual compose/env/provider entry points and latest failing probe logs. Do not repeat the previous repository-wide investigation. Save a short checkpoint immediately; preserve untracked work.
2. Establish a quick Online regression baseline and read-only canonical inventory. Identify the actual backend, running portal processes, gateway and AI/storage endpoints. If external accounts/network are unavailable, mark BLOCKED and proceed with independent fixes.
3. Fix the existing projection/control-sync and Store/User CRUD failures; expose real tier and provisioning metadata; implement the Store Management UI/create form together with the backend. Test this flow on actual Docker data using dedicated test fixtures.
4. Verify important Admin/Client/Shipper workflows and fix remaining broken paths in both modes, including geocoding, media, realtime and AI. Prioritize shared root causes. Establish hosted Vercel-to-Docker connectivity using existing deployment/network infrastructure where available; do not change live deployment settings without authorization.
5. Run a compact final functional smoke pass, update the real `file_system_map.md` and `CUTOVER_PROGRESS.md`, and report remaining limitations honestly. Continue actionable work rather than stopping at the first successful probe.

**Test budget:** Target 5–15 minutes of active test execution per verification batch, not a deadline for the entire implementation. Use short bounded requests (typically 10–30 seconds, allow a documented cold-route compilation or provisioning operation longer only when needed). Stop a hanging/redundant test and capture its last error instead of extending timeouts repeatedly. Keep the normal launcher running for related probes; restart only affected processes or when switching mode. Reuse prior successful results only if their code/config/fixtures have not changed and label them as prior evidence. No k6/load/stress/soak tests, massive seed datasets, all-browser/device matrix, repeated full Playwright suite, full monorepo production builds after every edit, repeated npm installs, or Docker-wide rebuilds/prunes. Targeted syntax/typecheck and contract tests for changed components; one representative browser path for each portal/provider where feasible; small API probes for remaining menu actions; read-only DB assertions for side effects. One final relevant typecheck per changed portal if feasible; only run a focused build/deployment validation for actually changed hosting artifacts where needed. Existing full tests must remain intact and runnable; do not weaken assertions or delete tests. A full E2E suite is not required to be rerun merely to satisfy old wording, but a real end-to-end business flow and key negative authorization checks remain required. If a focused test fails, diagnose -> fix -> rerun that test -> small dependent regression, not the entire suite. Record exact executed commands, exit codes and coverage. A skipped or unrun heavyweight test is NOT TESTED, not PASS. Do not declare full parity or set `applicationParity:true` on smoke tests alone.

### 1. Understand and verify the connection between the two backends

The same three portal codebases must work without manually editing source when changing backend. Backend mode and deployment location are separate dimensions. Supabase Online and Docker have independent business datasets by default; 'connected' means the selected application/provider can reach its actual backend, not automatically replicating or merging the two datasets. Retain existing explicit export/import/migration mechanisms if present; verify their safe preview/validation/rollback behavior using isolated local fixtures, not a production data swap. Do not add implicit dual writes or automatic fallback. If the user needs the same live data in both, document the separate migration/synchronization workflow and its limits rather than assuming it exists.

Required deployment matrix (verify actual environment and provider code; names below are logical, not permission to invent conflicting env vars):

| ID | Portal execution location | Selected business backend | Required path |
|---|---|---|---|
| D1 | Local Next.js 3000/3001/3002 | `GREENPLUS_DOCKER=false` | Portal server -> Online provider -> configured Supabase project, Shared DB/Shared Schema |
| D2 | Local Next.js 3000/3001/3002 | `GREENPLUS_DOCKER=true` | Portal server -> local canonical gateway 4200 -> identity/catalog/tenant database or schema |
| D3 | Vercel-hosted Admin/Client/Shipper | Online mode | Vercel server functions -> configured Supabase Online; independent of local Docker for core business |
| D4 | Vercel-hosted Admin/Client/Shipper | Docker mode | Vercel server functions -> authenticated HTTPS bridge/private connectivity -> user's local Docker canonical gateway and approved service endpoints -> actual canonical data |

- D3 and D4 may use separate Vercel preview/projects/deployments or approved server-side routing if the existing architecture explicitly supports it. Preserve the currently working production Online deployment; do not flip its backend without explicit permission. Do not allow an arbitrary browser flag, header, query param or localStorage value to select a privileged backend; the backend is a trusted server configuration. Explain how simultaneous local Docker and Vercel Online sessions coexist and stay separate. No global session/cookie/cache leakage across providers or deployment origins.
- Trace mode resolution (`GREENPLUS_DOCKER`, legacy aliases only where supported, defaults, precedence, .env loading, build/runtime distinction) and actual endpoint selection in all three portals. Find and fix unconditional local-only/Online-only guards or URL assumptions in shared business paths without weakening fail-closed guards. Keep `assertSupabaseOnlineBackend()` effective in Docker mode. Audit browser SDKs, server routes, storage URL generation, SSE/realtime subscriptions, AI transport, auth redirects/callbacks, cookie domain/origin and manager store context. If hosting guards were intentionally fail-closed (e.g. VERCEL checks), adapt only the appropriate remote gateway client with authentication and explicit configuration; retain local-only protections for seeding, SQL scripts and provisioning internals.
- Document actual flow by source file and function from browser -> Next.js API/server -> provider -> transport -> DB/schema/storage/AI -> response. Verify with small authenticated requests, redacted correlated logs and scoped DB reads, not solely health endpoints. Prove that D1/D3 do not access Docker business data and D2/D4 do not access Supabase Online business data. Test denial of the wrong backend and correct behavior on unavailable selected provider (clear actionable error, no silent fallback). Preserve RLS and RBAC. Keep external integrations explicitly independent of business backend selection.
- On Windows use `$env:GREENPLUS_DOCKER = 'false'; npm run dev` and `$env:GREENPLUS_DOCKER = 'true'; npm run dev` in separate fully stopped/restarted runs; confirm ports 3000/3001/3002 are not stale mode processes. Preserve CLI/TUI logging, clipboard, scrolling and current port allocation. Do not stop unrelated containers. Keep canonical :4200 distinct from legacy :4100; check actual gateway version/revision, not just listening port.

### 2. Vercel + Docker local remote connectivity — explicit deliverable

The user wants hosted portals to be able to use the local Docker backend as well as the existing Online mode. A Vercel function's `localhost`, `127.0.0.1`, Docker service DNS and private LAN IP are not the user's PC. CORS, rewrites or setting GREENPLUS_DOCKER alone cannot bridge this gap. Do not claim D4 works unless a request from a real hosted environment reaches the correct local backend.

- Inspect current Vercel projects/config (`vercel.json`, root directories, build commands, existing environment examples, preview/prod distinctions), reverse proxy/tunnel/domain/remote gateway config and any prior deployment scripts. Reuse working authenticated connectivity rather than create a second competing tunnel. Record what exists, what is missing and actual URLs with secrets redacted.
- If no bridge exists, implement/document a minimal supported secure remote transport: e.g. existing authenticated HTTPS reverse proxy via an outbound tunnel (Cloudflare Tunnel + Access service-to-service policy is one possible approach, not a mandatory paid vendor), or verified private network connectivity available to the user's plan. Prefer one controlled ingress exposing only required application endpoints, not every container. Prepare config templates, environment examples, route allowlist, startup/stop/check commands and health probes in repo. Do not create public DNS, tunnels, external accounts, rotate keys or deploy to production without authorization; if unavailable, mark live hosted verification BLOCKED and deliver ready-to-configure code plus exact remaining steps. No fake hostnames claimed as live. Do not require purchase of a plan to finish unrelated local work.
- Server-only credentials and gateway authentication are mandatory; tunnel auth is additional to canonical session/RBAC/tenant authorization. Never expose PostgreSQL 5432, raw PostgREST, Docker daemon/socket, pgAdmin, Studio, SeaweedFS admin/S3 credentials, internal identity endpoints or privileged generic SQL/control endpoints directly to the Internet. Permit only narrowly scoped app operations. If hosted store creation needs provisioning, call a local authenticated, narrowly scoped orchestration service with validated tier, actor and idempotency key; Vercel must not execute local Docker CLI or mount Docker socket. Prefer bounded pending/status workflow if provisioning takes longer than a request. Keep local-only seed/setup safety guards.
- Separate internal service URLs from public/browser-safe media URLs. Check signed uploads/downloads, correct origin/CORS, media MIME/range and signed URL expiry. Route only necessary object operations through authenticated/signed transport. For realtime/SSE/WebSocket, inspect runtime support and function duration limits; choose supported direct authenticated realtime endpoint or bounded SSE/reconnect strategy, preserve event ordering/scope, never assume indefinitely running Vercel functions. For AI, server-side portal requests must reach the correct AI service using the same secure bridge or approved separate endpoint; never hand private service credentials to browser.
- Verify TLS, host/origin allowlists where applicable, service credentials, request size/timeouts, rate limits, session handoff and role checks; reject unauthenticated/wrong-tenant requests, avoid caching user-specific responses across tenants. Check Vercel function build/runtime env propagation and deployment restart/redeploy needs; never put gateway keys into NEXT_PUBLIC variables or committed env files. Use existing secret-management mechanism.
- D3 smoke: from actual hosted URL, authenticate using authorized account; load stores/products and one portal-specific business read, check correct provider and no Docker business dependency. D4 smoke: preferably isolated Preview deployment; verify health from hosted server, actual auth session, list stores and tiers, one scoped read per portal, a safe isolated Docker mutation with DB verification if authorized, signed media and one realtime/AI request where available; verify forbidden/unauthenticated request; prove by correlated local logs/DB records that Vercel uses this PC's canonical stack. No production Online mutations. Distinguish local simulated hosted config from actual hosted evidence. If no Vercel access/domain/tunnel credentials, report precisely which step cannot run.
- Document operational limitation: the local Docker host and bridge must remain online/reachable; sleep, restart, ISP outage or tunnel failure interrupts D4, not D3 core business. Fail closed with clear UI error; no automatic switch to Online. Include rollback to known-good Online deployment and how to disable the bridge without deleting data.

Reference docs for checking actual platform constraints: https://vercel.com/docs/environment-variables ; https://vercel.com/docs/functions/limitations ; https://vercel.com/docs/functions/streaming-functions ; https://developers.cloudflare.com/tunnel/ ; https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/ . Use existing supported options and verify plan/runtime capabilities rather than hardcoding assumptions about limits.

### 3. Store Management — visible tier in list AND in create form, no cosmetic implementation

Preserve all detailed A21–A25 instructions below. The user's explicit requirement is to immediately see Basic/Pro/Enterprise in the existing `/settings/stores` list and choose the tier during creation in Docker mode, not search for it inside a detail view or Docker Desktop.

- Docker list: visible `Gói / Tier` column on each row, Basic / Pro / Enterprise badges, `Mô hình lưu trữ`, business and tenant/provisioning status, counts and filters for all three plus unknown/unregistered; detail action for true authorized database/schema/slot and synchronization state. Counts reflect the full authorized filtered dataset, not only current page. Preserve search, CRUD, Vietnamese text, manager/contact/address fields, pagination and mobile layout. Online list states actual shared-schema model, not fake isolated tiers; if commercial tier exists preserve it separately. Explicit current backend indicator in both list and Add/Edit form.
- Docker create: required explicit tier selection and clear physical isolation description; Basic maps to existing `regular` enum if confirmed; Pro provisions dedicated schema; Enterprise provisions dedicated DB. Persist selected tier in actual catalog, identity and business projections and reflect result after refresh. Provisioning state and errors visible, safe retry, no duplicate tenant on double submit, no client-supplied physical DB names. Preserve current tier in edit; no unsafe migration by changing dropdown value. Online create uses original shared-schema behavior, hides Docker physical-provisioning options; preserve existing commercial-tier selection only if supported by real data. Never require Docker to create Online stores.
- Reconcile fixed A/B vs dynamic Enterprise and Pro; show unassigned infrastructure separately for platform admins only; do not fabricate store rows. Verify demo tenant IDs and Synthetic Store A16 against actual data, including potential partial writes from previous failed probes. Role IDs may differ between control and tenant plane; fix mapping based on confirmed constraints and stable identity, not blanket UUID rewrites. Managers/employees only see scoped stores/permissions.
- Test one isolated store creation per actual Docker tier, confirm registry and physical DB/schema, verify UI filter/count and edit persistence, cross-tenant denial, failure/retry if feasible with safe fixture. Reuse existing fixtures for other workflow tests. Online CRUD only on approved isolated fixtures; otherwise read-only listing/form validation and explicit NOT TESTED for mutation. Verify same Store Management UX when hosted D3/D4 where reachable. No arbitrary production store creation or deletion just to demonstrate tiers.

### 4. AI container and service audit — not just ai-assist health

Inventory ALL existing AI-related containers, services, images, compose profiles, scripts, providers/models, caches/volumes and portal call sites (names must come from actual source; do not invent additional services). Include `greenplus-services-ai-assist-1` (previously observed :8100), any configured inference/embedding/RAG/vector/model services and any external AI integrations if present. Distinguish running service, stopped optional profile, missing dependency, duplicate/legacy and unrelated project. Do not download multi-GB models, retrain, benchmark or rebuild all AI containers. Do not print API keys or real user prompts.

- Inspect actual compose service dependencies, startup args, environment key names (not values), port/internal DNS/host mapping, GPU/CPU requirements only if applicable, healthcheck, logs, restart behavior, provider/model configuration and supported endpoint contracts. Verify local `ai-assist` is in GreenPlus Services and available when intended. Identify whether Online mode intentionally needs local AI or uses configured remote AI. Core Online business must still work if optional AI is unavailable; AI features should expose accurate unavailable state rather than fake response or silently use different business backend.
- Trace Admin/Client/Shipper AI and support UI -> API -> auth/permission/tenant context -> selected AI provider -> real service response. Check streaming if used, tool/data retrieval permissions and tenant scoping for context/RAG, no cross-tenant leakage or privileged business mutations by AI. Verify one small benign actual inference/request for each distinct configured transport/model that is required, representative portal requests per role, and a permission denial. A `/health` 200 or mocked completion is not inference success. If missing provider keys/model/network or quota, capture sanitized failure and mark BLOCKED, continue other work. Do not spend large model quota on test prompts.
- Verify correct URLs local Online/Docker and hosted Online/Docker; Vercel cannot call host :8100 via localhost. Route remote AI through existing authenticated gateway/bridge if applicable, not a public unauthenticated model endpoint. Check safe behavior with AI service disabled/unreachable; core checkout/store workflows must not fail solely because optional AI is down. If AI data access uses Online-specific code in Docker, migrate the data retrieval path without mixing business providers. Preserve legitimate external inference APIs explicitly configured for both modes.
- Produce AI inventory table: service | compose/profile | image/actual port | endpoint/provider/model (nonsecret) | dependencies | portal callers | D1/D2/D3/D4 status | real request evidence | error/next step. Rebuild/restart only changed AI service if necessary. Preserve volumes, caches and unrelated containers.

### 5. Functional acceptance smoke matrix (small real workflows first)

Use existing scripts/probes (e.g. `tests/e2e/admin-docker-probe.mjs`) and reusable test tenants. Do not count a successful page shell or `GET /api/auth/session` HTTP 200 alone as auth success. Assert correct actor/tenant/data, HTTP status, expected business outcome, relevant DB mutation and role denial. Cover required API families with targeted lightweight calls, use representative UI actions for meaningful workflows, and explicitly record untested variants. In Online use approved test accounts/fixtures or read-only checks; no live payment, real customer notifications or production mutations. In Docker use isolated demo/test records, small quantities, deterministic idempotency keys, no mass reseeding. Clean up only test records through safe existing workflows; preserve evidence and record any partial state. Do not stop at first external provider outage.

| Functional area | Minimum practical check |
|---|---|
| Startup & provider selection | Normal launcher, all 3 portals, correct mode and endpoint, one authorized data read and wrong-backend denial |
| Auth / RBAC | Admin, Manager, Employee where supported, Customer, Shipper; protected API and one cross-tenant denial across relevant Docker tiers; existing MFA/session flow where configured |
| Store / tenant | Tier list/filter/count, Add Store each tier, edit and supported delete/deactivate only safe fixture; actual registry, role mapping and DB/schema |
| Admin operations | Users/permissions, product/category, supplier/batch/inventory/price, order/delivery, dashboard/reports/settings/support; representative reads and core CRUD on isolated fixtures, fix 500/403 unexpected failures |
| Client | Browse correct store/catalog, selected-cart checkout preserving unselected items, buy-now, address, order status; test real persisted synthetic COD order |
| Shipper | Assigned order, valid status progression and completion; updated Admin and Client state, deny unassigned/cross-tenant request |
| Cross-portal | One complete Admin -> Client -> Admin -> Shipper -> Client order lifecycle in Docker; representative tier-scoped checks for remaining tiers; safe Online equivalent where fixtures authorized |
| Storage / location | One real media upload/read/delete test per selected provider where authorized; signed path if supported; valid address/geocoder response or specific external BLOCKED |
| Realtime / activity | One authorized event produced and received by correct portal/tenant; no leakage, reconnect/error handling |
| AI | Real small authenticated request, optional failure handling, correct tenant context, inventory above |
| Hosted | D3/D4 as in section 2, with actual hosted evidence or clearly stated blocker |
| Switching | Online -> Docker -> Online, no stale processes/session/provider confusion, no implicit sync; use existing local Docker infrastructure |

If the remaining required workflows are too many for the current quota, implement the core fixes and record exact NOT TESTED rows; do not misrepresent readiness. Test evidence levels: static inspection, contract/unit, local API+DB, local UI, hosted API/UI. Keep these distinct. Required final report statuses: PASS / FAIL / BLOCKED / NOT TESTED, with evidence, exact remaining issue and next action. Do not inflate progress percentages.

### 6. Mandatory update of `file_system_map.md` — source-of-truth operational map

Update the EXISTING root/project `file_system_map.md` (use actual existing filename/case if different; avoid duplicates on Windows). If absent, create root `file_system_map.md`. This is a mandatory final artifact, not a suggestion to generate generic SRS text. Base it on current source and verified runtime, not old assumptions or hypothetical design. Read old map and preserve still-relevant sections; remove/mark obsolete paths, scripts, ports and architecture as historical; update in place. Start a short outline/checkpoint early and finalize after fixes. Use Vietnamese for explanations where consistent with existing docs, preserve code identifiers in English. Provide concise overview and detailed navigable sections; no exhaustive listing of node_modules/build output or copying full source. Link relative repo paths with actual names, not invented locations. Keep separate current implemented, intended, legacy, external and unverified components.

Required content:

1. **Repository structure:** actual directory tree, root entry points, packages, each portal's frontend/backend/API structure, Docker groups, scripts, tests, docs, generated/ignored files. Important file path -> purpose -> caller/dependency -> active backend(s). Include recently changed and new files, exact module/function exports when meaningful, and identify deleted/renamed paths. No secrets, hashes, session tokens, raw .env contents, actual credentials or private endpoint tokens.
2. **Feature-to-code map:** Admin, Client and Shipper menu/business workflow -> page/component -> API method/path -> service/repository -> provider guard/transport -> database table/schema/RPC -> storage/realtime/AI if applicable -> existing test or smoke evidence. Include store management list/create/edit and actual tier selection/provisioning chain, identity/session/RBAC/tenant resolution, `/v1/portal/`, `/v1/control/sync`, projection mapping, order and delivery workflow, inventory, media and support. Confirm paths against current worktree; avoid repeated listings, use tables and references.
3. **Architecture & data flows:** Mermaid or text diagrams for Online, local Docker, hosted Online and hosted Docker (D1–D4). Show browser, Next.js server, provider selection, Supabase project, authenticated remote bridge, canonical gateway, catalog/identity, shared DB, Pro schema, Enterprise DB, storage, realtime, AI and service boundaries. Explain whether/how backends are connected, separate data, explicit export/import only, no silent fallback. Clearly label not-yet-implemented or blocked paths; don't draw a proposed tunnel as operational.
4. **Tenant inventory and data model:** actual catalog/identity/business DB roles, tables and keys, Basic/regular terminology, Pro/Enterprise provisioning entry points, fixed vs dynamic slots, actual registered demo mappings (redact sensitive data, use safe identifiers), actual DB versions, isolation and RBAC, sync/retry/rollback and orphan detection; explain A16 and fixed A/B discrepancy based on evidence. Include status and how to verify, not credentials. Describe safe tier edits vs actual data migration.
5. **Runtime and deployment map:** each group/container/service, compose path/profile, image/verified version, internal vs host vs hosted endpoint labels, port mapping, healthcheck, dependencies, active/optional/legacy state. Keep Admin 3000, Shipper 3001, Client 3002, gateway 4200, legacy 4100, Studio 54323, pgAdmin 5055, storage gateway 8340, AI 8100 as prior expectations; verify actual values and explain differences, including production packaged web ports. Do not conflate local Supabase admin tooling with Online or canonical business backend. Verify actual pgAdmin/Studio observability capabilities.
6. **Configuration and runbook:** actual env variable names, scope (root/portal/server/browser/compose/Vercel preview/prod), source/precedence/default, required vs optional per D1–D4, sample placeholders only, safe local commands and normal launcher, how to switch and confirm provider, Vercel remote bridge setup/stop/health/rollback, authentication origin/cookie settings, storage URLs, realtime reconnect, AI enable/disable and log commands. Document user-visible failure when local host is offline. Explain where to set secrets without copying values. Keep `.env.example` and actual code consistent; no hardcoded localhost for hosted paths.
7. **AI service map:** inventory from section 4, exact compose/files, portal APIs, provider/model config names, transport and dependencies, local/hosted behavior, health vs actual inference evidence, troubleshooting and optional degradation.
8. **Test & evidence map:** short functional smoke commands, actual script paths and expected outcomes, targeted tests, latest result/date/mode, explicit remaining BLOCKED/NOT TESTED, known errors and remediation. Explain heavyweight suites remain available for later CI, not needed on each development edit. Link `CUTOVER_PROGRESS.md` for chronological handover; do not duplicate entire history. Include feature parity and D1–D4 status matrix.
9. **Verification of map itself:** check listed important paths exist (`Test-Path`, `git ls-files` plus untracked new files, or equivalent), script names match package.json, route paths match source, ports/config match compose and actual process/runtime evidence, links/diagrams readable. Do not mark a file as created if it doesn't exist. Record any documentation gaps or unavailable runtime evidence. Return the actual modified map path and a concise summary of changes. No separate large documentation project, no invented file tree.

### 7. Additional acceptance criteria (A26–A33)

| ID | Mandatory result |
|---|---|
| A26 | Explicit D1/D2 provider selection traced and verified for all portals, separate data and no cross-provider fallback; configuration/switch commands documented. |
| A27 | D3 Vercel Online regression checked on actual authorized deployment; core business independent of local Docker. Missing access = BLOCKED, not PASS. |
| A28 | D4 authenticated Vercel-to-local Docker transport configured and tested from actual hosted environment, with local evidence, safe remote provisioning and media/realtime handling as applicable; no raw DB/admin/socket exposure. Missing deployment/network prerequisites explicitly BLOCKED. |
| A29 | All AI-related containers/services inventoried and required real inference/portal requests verified, with role/tenant scope, correct endpoints and optional failure behavior across applicable modes. |
| A30 | Existing `file_system_map.md` updated from current source and runtime with feature paths, provider flows, deployment/tenant/AI map, env and functional runbook; path/config accuracy checked. |
| A31 | Compact actual functional workflows verified in both modes using approved fixtures; targeted checks only, evidence/limitations recorded; heavyweight suites not repeatedly executed or falsely marked passed. |
| A32 | Store list and Add Store form show explicit backend and correct Basic/Pro/Enterprise choices in Docker, backed by real metadata/provisioning; Online preserves shared-schema CRUD and accurate tier semantics, including hosted variants where reachable. |
| A33 | Selected-backend outage/incorrect selection fails safely, no automatic cross-provider switch, no secret leakage, no unauthorized live deployment or production data changes; practical rollback and recovery instructions. |

A15 interpretation for this run: targeted changed-code typechecks/contracts plus real representative functional E2E/smoke evidence are required; do not rerun heavy full build/test matrix solely due to historical wording. Report broader certification as NOT TESTED if not executed. Full release certification and functional smoke readiness are distinct. Keep A01–A25 functionality/security criteria, do not waive them. Final report includes A01–A33, D1–D4 matrix, feature parity (Online / Docker Basic / Pro / Enterprise), AI inventory and changed paths. Each PASS requires evidence; if actual hosted access is unavailable, do not claim hosted connection completed. Maintain `CUTOVER_PROGRESS.md` after each meaningful fix, especially before quota interruption.

**Deliver actual code and working business flows, not another long plan.** Do not deploy or spend money without permission. Do not claim that Vercel is connected to local Docker until verified. Finish the file map even when external verification is blocked; mark that limitation clearly.

---

## CURRENT CHECKPOINT — supersedes older priority instructions below

The previous agent was interrupted by model quota, and the user has not been able to send the continuation prompt. Resume when quota is available. Follow the latest execution contract above first; this checkpoint supplies prior evidence and detailed business requirements; retain all earlier architectural constraints and A01–A20 acceptance criteria; A21–A25 are additional mandatory Store Management requirements. Historical errors below are evidence, not necessarily current failures. Read CUTOVER_PROGRESS.md, git status --short, git diff --stat, relevant diffs and existing test logs. Preserve all tracked/untracked changes, existing local volumes, seed accounts, and workspace logging/scrolling/clipboard functionality. Do not restart the migration, reset databases, rotate credentials, or repeat completed investigation unnecessarily.

### Latest reported evidence (recheck after subsequent changes)
- Docker portals 3000 Admin, 3001 Shipper, 3002 Client and canonical gateway 4200 listening; gateway and identity health HTTP 200.
- Admin probes passed for platform admin and Regular/Pro/Enterprise manager scopes; unauthorized 401 and cross-tenant 403 verified. These results predate later changes.
- 44 unit/contract tests and Admin/Client typechecks previously passed. Later location regression command failed; do not claim current green status.
- /v1/portal/ transport and /v1/control/sync implemented; fixed and dynamic DDL upgrades reported applied. AI/support and Client /api/stores returned 200.
- Phase 2B store/user CRUD and projection synchronization remain unverified/failing; geocoding previously returned 503; SeaweedFS roundtrip failed. Full cross-portal E2E and Online regression not certified.
- Last agent stopped diagnosing /v1/control/sync and gp_canonical_sync_projection: role/user UUID mapping, unique constraints, FKs, registry and tenant projections. Resume using prior logs; no confirmed root cause yet.

### P0-A — Confirm real canonical tenant inventory and topology before further changes
The user's latest docker ps -a shows healthy canonical gateway on 4200, catalog postgres:16-alpine, canonical shared and fixed enterprise A/B postgres:17-alpine, dynamic Pro REST c33ea2dc..., dynamic Enterprise DB/REST 92552297..., identity REST and storage/AI services. Legacy gateway on 4100 is unhealthy; older legacy REST/DB containers are stopped. Some packaged web containers are stopped (3100–3102); normal dev portals run separately on 3000–3002. Container existence/health is NOT proof of tenant registration or working business access.

Admin currently displays four stores: GreenPlus Demo 2cf857bf, GreenPlus Demo c33ea2dc, GreenPlus Demo 92552297, GreenPlus Synthetic Store A16. User cannot see all expected Enterprise tenants and asks whether this is actually connected to greenplus-three-tier. The provided demo seed generates ONE Regular, ONE Pro and ONE Enterprise tenant; fixed A/B databases are not necessarily active stores. Do not invent tenants or expose every database as a store. Determine whether fixed A/B are test slots, assigned tenants, or unused infrastructure; reconcile actual intended topology from compose, registry, migrations, existing documentation and data.

Run read-only inventory queries first (verify schema/table existence where necessary):
```powershell
docker exec greenplus-three-tier-catalog-db-1 psql -U postgres -d greenplus_catalog -c "SELECT * FROM canonical_catalog.tenant_registry ORDER BY tier, slot;"
docker exec greenplus-three-tier-full-shared-db-1 psql -U postgres -d greenplus_full_shared -c "SELECT store_id,name,manager_id,status FROM gp_control.stores;"
docker exec greenplus-three-tier-full-enterprise-a-db-1 psql -U postgres -d greenplus_full_enterprise_a -c "SELECT store_id,name,status FROM public.stores;"
docker exec greenplus-three-tier-full-enterprise-b-db-1 psql -U postgres -d greenplus_full_enterprise_b -c "SELECT store_id,name,status FROM public.stores;"
```
Inventory dynamic Enterprise DBs and Pro schemas using registry-resolved destinations (not hardcoded names); verify each tenant's actual DB/schema, REST transport, status, membership, store projection and Admin API/UI visibility. Produce a mapping: store ID/name | tier | registry status | slot/schema/database | actual container | identity record | business record | Admin visibility | evidence. Include fixed slots and legacy resources separately, even if unassigned. Verify platform admin can see all authorized active stores and managers only authorized ones. Explain synthetic A16 status and any partial writes. Never seed duplicate stores just to make the UI show more rows.

Trace actual requests through the running Next.js portals -> selected provider -> canonical gateway :4200 -> correct catalog/identity/tenant transport -> actual PostgreSQL. Verify by scoped read-only queries and correlated request logs; then test controlled mutations on isolated Docker fixtures, including database side effects and cross-tenant negatives. No direct Online fallback or accidental legacy gateway usage. If old 4100 gateway is unused, document it; do not delete containers/volumes without approval. Check why catalog is PostgreSQL 16 while target canonical architecture is PostgreSQL 17; assess compatible upgrade plan if required, no unsafe in-place major-version image swap. Verify expected compose grouping and ports without changing unrelated projects.

### P0-B — Establish Supabase Online regression baseline BEFORE substantial further implementation
Docker is an additional backend, not a replacement. GREENPLUS_DOCKER=false must retain Supabase Online Shared DB/Shared Schema, original auth/session/RBAC/RLS, Storage, Realtime and all three portals. GREENPLUS_DOCKER=true must use independent canonical Identity/RBAC, Regular shared schema, Pro dedicated schema, Enterprise dedicated DB, SeaweedFS and independent Realtime. Same frontend, API contracts and business semantics. Audit recent shared changes in supabase.ts, identity-db.ts, authorization.ts, actor.ts, manager-scope.ts, tenant-store.ts, portal-tenant-db.ts, user-management.repository.ts, StoreSwitcher.tsx, with-sentry.ts, location provider and all modified routes. Verify provider selection at runtime, not just imports.

Use normal PowerShell launcher: `$env:GREENPLUS_DOCKER = 'false'; npm run dev` after stopping existing portal processes and confirming ports are free. Do not reuse a server from another mode. Test original authorized Online accounts with read-only probes or explicitly isolated approved fixtures, no production mutations, destructive migrations or credential disclosure. Check all three portals, stores/users/permissions/products/orders/deliveries, auth, Storage, Realtime and AI. If credentials/network unavailable, record exact BLOCKED evidence and continue independent work. Restore Docker mode using `$env:GREENPLUS_DOCKER = 'true'; npm run dev`. Fix Online regressions without removing Docker paths; neither mode may fall back to the other.

### P0-C — Resume failing control-plane projection and CRUD
Continue from /v1/control/sync, gp_canonical_sync_projection, canonical-control-sync.ts, gateway.mjs, business.mjs, identity.mjs, sql.mjs. The supplied demo seed explicitly creates distinct identityRoleIds and tenant.roleIds per tier. The same semantic roles may have different UUIDs in gp_control.roles and tenant roles. In public shared schema multiple stores may have local role records; do not assume names are globally unique or blindly copy role UUIDs. Verify actual constraints, grants, scoped role mapping, memberships, user IDs and projections. This is a candidate cause, not a confirmed diagnosis. Preserve identity/security semantics; do not disable constraints or overwrite unrelated roles. Use explicit stable mapping, transactional local updates, idempotent cross-database synchronization and safe retry/reconciliation of partial writes. Test Store/User/Employee CRUD, permissions, catalog registration, projection integrity, duplicate requests, failure recovery, Regular/Pro/Enterprise isolation and newly provisioned tenants. Inspect A16 partial records before retry; do not delete user data indiscriminately. Ensure seed/check semantics remain clear: check is not seed and may perform demo checkout writes; do not treat it as read-only.

### P0-D — Redefine Admin Store Management: make tiers and physical tenancy visible

This is a NEW mandatory user requirement, not optional polish. The current `/settings/stores` (Vietnamese: Danh sách cửa hàng) displays names, addresses, managers and business status, but does not clearly identify Basic/Pro/Enterprise or distinguish actual registered tenants from spare database infrastructure. The user should never have to inspect UUID prefixes, Docker Desktop or raw SQL to know which tier a store uses. Implement this in the existing Admin page and its existing API/service/repository flow, preserving its design system, Vietnamese labels, CRUD, search, pagination, permissions and responsive layout. Do not build an unrelated dashboard or rewrite other pages. Start the UI work after the read-only inventory and Online baseline, and implement it alongside the synchronization/CRUD fix. Do not wait until the end of cutover to expose the tier.

#### 1. Terminology and authoritative data contract

- UI labels: **Basic**, **Pro**, **Enterprise**. Existing canonical registry code may use `regular` for Basic; keep the existing persisted enum and explicitly map `regular` to Basic (verify whether `basic` is an existing alias). Do not rename database values or create a fourth tier merely for display. Verify all existing contracts before changing them.
- Docker physical model: Basic = Shared DB / Shared Schema; Pro = Shared DB / Separate Schema; Enterprise = Database per Tenant. Pro and Enterprise must identify the real allocated destination, including dynamically provisioned tenants. Never infer the tier from store name, UUID prefix, presence of a container or frontend selection alone.
- Separate business status (active/inactive/etc.) from provisioning/registry status (use the actual supported lifecycle enum, including pending/provisioning/active/failure when supported). A business-active store with an absent or non-active registry entry is an inconsistency, not a healthy tenant.
- Supabase Online remains Shared DB / Shared Schema for every store. Do not label its physical storage as isolated Pro/Enterprise. If Online already has commercial subscription tiers, display them separately from the actual deployment model; otherwise display `Shared DB / Shared Schema` and tier `Không áp dụng` (or a clearly documented equivalent). Never silently invent Basic subscriptions or persist Docker metadata to Online to make the UI look consistent.
- Build an authoritative server-side store + tenancy view using the selected provider. In Docker mode join/reconcile authorized control-plane stores with catalog registry metadata and resolved routing destination using the canonical gateway and approved scoped APIs. Preserve the existing `/api/stores` response contract; use additive typed fields or a dedicated authorized metadata endpoint if required. Batch metadata lookups; avoid one extra network request per row. Validate response shape and expose an explicit unknown/mismatch state rather than defaulting missing tier to Basic.
- Example logical DTO (names may be adapted to existing conventions): `storeId`, `storeName`, `backendMode`, `tier` (nullable when not applicable/unknown), `isolationModel`, `businessStatus`, `provisioningStatus`, `tenantSlot`, `schemaLabel`, `databaseLabel`, `routingStatus`, `canManageTier`. Only include operational details authorized for the requesting role. Never expose DSNs, passwords, keys, internal addresses or unrestricted database access to the browser.

#### 2. Redesign the existing Store Management page

Use existing UI components, typography, colors and spacing. Retain a familiar list-based management page, not a separate technical console as the default view.

- Header: `Quản lý cửa hàng` / `Danh sách cửa hàng`, with current backend indicator (`Docker Multi-tenancy` or `Supabase Online`). Show a concise explanation of the current isolation model.
- Docker overview: total authorized stores and Basic / Pro / Enterprise counts, plus an explicit `Chưa xác định / Lỗi đồng bộ` count when applicable. Counts must reflect the actual authorized dataset, not only the visible paginated page; clearly label their scope. Make tier summary cards or tabs clickable filters if consistent with the existing UI.
- Tier filter: `Tất cả | Basic | Pro | Enterprise` and an explicit unknown/unregistered filter when applicable. Retain existing text search and business-status filter; add provisioning-status filter if supported. Combine filters correctly with pagination and display a clear empty state. Do not lose selected filters on ordinary refresh/CRUD. Preserve stable ordering and prevent duplicate rows.
- Main table: `Cửa hàng` (name + short/available ID), `Gói / Tier` (visible Basic/Pro/Enterprise badge), `Mô hình lưu trữ` (shared schema / separate schema / separate database), `Quản lý`, `Trạng thái cửa hàng`, `Trạng thái tenant`, and existing address/contact/hours/actions. Fit the current layout with responsive columns, details drawer or horizontal overflow rather than removing existing business fields. Tier must be visible without expanding a drawer or hovering. Use distinct text labels; color cannot be the only indicator.
- Add a `Chi tiết tenant` action or expandable detail panel for authorized platform admins: full store ID, tier, real registry status, assigned slot, schema/database display name, fixed vs dynamic assignment if supported, and a human-readable routing/synchronization status. Show only facts backed by registry/routing data; do not claim live health if no live probe has been performed. Clearly separate `Chưa đăng ký`, `Chưa cấp phát`, `Đang cấp phát`, `Đang hoạt động`, and failed/inconsistent states as appropriate to the actual lifecycle.
- Add a separate platform-admin-only tenant inventory section/tab if needed to show registered tenants with missing store projections and unassigned fixed Enterprise A/B resources. These are NOT normal business store rows. Distinguish active tenant, provisioning, orphaned/missing projection and spare/unassigned infrastructure. Do not make up stores to fill a list. Operational inventory failures must not silently become an empty successful list.
- Manager/employee views must preserve existing store scope and permission restrictions; show only authorized stores and applicable information, never platform-wide counts or infrastructure details. No new privileges merely because UI controls exist.
- Online mode: retain original CRUD and listing functionality; show clear Online/shared-schema indicator, hide Docker-only provisioning controls and inventory, and display tier filters only if backed by actual existing commercial-tier data. No Docker endpoint calls, no dependency on running Docker, no fake tier records. Test the page in Online mode with Docker unavailable or blocked where safe.

Illustrative Docker UI (not a request to hardcode these counts or records):

```text
Quản lý cửa hàng                         [Docker Multi-tenancy]
Tất cả (n) | Basic (n) | Pro (n) | Enterprise (n) | Lỗi đồng bộ (n)
[Tìm kiếm...] [Gói: Tất cả] [Trạng thái cửa hàng] [Trạng thái tenant]
                                                        [+ Thêm cửa hàng]
Cửa hàng                 Gói         Mô hình lưu trữ          Tenant
Demo Regular             Basic       Shared DB / Schema       Active
Demo Pro                 Pro         Separate Schema          Active
Demo Enterprise          Enterprise  Separate Database        Active
Synthetic A16            Chưa rõ     Chưa xác minh            Kiểm tra đồng bộ
```

A16 is illustrative only: inspect its real registry and projections before displaying any specific tier/status.

#### 3. Store creation, editing and tier lifecycle

- In Docker mode, the existing Add Store form must include an explicit required Basic/Pro/Enterprise selection, defaulting only according to existing verified business rules (otherwise require selection). Explain physical isolation and provisioning consequences beside the option. Include the selected tier in the validated backend request and persist it through the authoritative registry. Do not implement a cosmetic dropdown that is ignored by the server.
- Route through the existing canonical provisioning orchestration: Basic gets correct shared-schema scope; Pro receives a dedicated schema and appropriate transport; Enterprise receives a dedicated database and appropriate transport. Reuse approved provisioning scripts/services rather than launching Docker from the browser or trusting client-supplied schema/container names. Ensure any server-side Docker control is narrowly authorized and follows existing architecture; never expose a generic Docker socket/API proxy to portals.
- Report provisioning states honestly. Do not show creation as fully successful/active before identity, registry, physical destination and required business projections are consistent. If provisioning is asynchronous, return an appropriate existing-compatible pending result and refresh/poll status in a bounded manner. If it fails, retain a clear failure state and safe retry/reconciliation path; prevent duplicate stores or duplicate tenant allocations on retries. Preserve location validation, manager assignment, role mapping and existing form fields.
- Editing a store's name/contact/manager must preserve its tier and destination. Display the current tier clearly in Edit Store. Do NOT implement arbitrary tier changes by overwriting a registry enum or moving data implicitly. A Basic → Pro → Enterprise migration is a separate data migration operation with backup, validation, cutover and rollback; only expose an editable tier migration action if an existing supported safe workflow is verified. Otherwise make tier read-only in edit mode with a clear explanation. Never silently drop tenant resources when deleting a store. Retain existing authorized delete/deactivate semantics, check dependencies and document any unsupported destructive operation.
- Online Add/Edit Store must retain existing business fields and original Online behavior; do not require Docker tier selection or provisioning. If a commercial tier selection already exists, preserve its original semantics without promising physical isolation.

#### 4. Required tests and evidence for the redesign

- Test tier normalization and DTO construction from real registry fixtures; missing/invalid tier must not silently resolve to Basic. Include active, pending, failed/unregistered, and spare fixed-slot cases according to supported lifecycle.
- Verify the existing demo Regular `2cf857bf...`, Pro `c33ea2dc...`, and Enterprise `92552297...` show the correct actual tier based on registry, not hardcoded IDs. Resolve A16 and fixed Enterprise A/B from real inventory. If A/B are spare, show them only as spare infrastructure; if assigned and missing, fix the underlying registry/projection/authorization issue.
- Browser test platform-admin `/settings/stores`: tier badges, counts, filters, combined search/filter, pagination, responsive layout, details panel, loading/empty/error states, refresh after CRUD. Verify counts and displayed destinations against read-only PostgreSQL queries and gateway routing logs.
- Create isolated Docker test stores through real UI/API for each tier, verify the request tier, registry state, correct actual database/schema allocation, projection consistency, and subsequent store-specific portal access. Run a safe failure/retry scenario and verify no duplicates or incorrect active status. Clean up only test fixtures through supported lifecycle; do not delete existing demo/user data or volumes.
- Verify cross-tenant managers cannot enumerate other stores/tiers or use detail/provisioning endpoints, and non-admins cannot forge tier/slot/database fields. Test unauthenticated requests and incorrect backend mode.
- Run Online browser and API regression for the same page: original list/search/CRUD contract and permissions preserved, no Docker-only controls or canonical data access; use read-only or explicitly authorized isolated fixtures. If credentials or safe mutation fixtures are unavailable, mark the relevant tests BLOCKED rather than pretending they passed.
- Run relevant unit/contract tests, Admin typecheck and targeted browser tests before full E2E. Save actual commands, exit codes, screenshots if available, and a tenant mapping table in the progress checkpoint. Add these checks to existing automated suites, not just a one-off manual demonstration.

#### 5. New mandatory acceptance criteria (extend A01–A20; do not replace them)

| ID | Required evidence |
|---|---|
| A21 | Authoritative Basic/Pro/Enterprise badges, actual isolation model, provisioning status, counts and filters on Admin Store Management; no fabricated or inferred tier. |
| A22 | Docker Add Store tier selection is wired end-to-end to real provisioning and verified physical DB/schema allocation for all three tiers, including safe failure/retry. |
| A23 | Platform-admin tenant details/inventory reconcile registry, identity, actual DB/schema and UI; fixed spare slots are clearly distinct from active business tenants; A16 explained. |
| A24 | Store Management Online regression passes, retains Shared DB / Shared Schema behavior and original functionality, has no mandatory Docker dependency, and distinguishes commercial tier from physical isolation. |
| A25 | Role-scoped list/count/filter/detail/provisioning tests pass, existing edit/delete permissions and lifecycle semantics preserved, responsive UI verified, no unsafe implicit tier migration. |

Include A21–A25 in the final acceptance table and feature-parity matrix. Do not declare completion just because the page visually shows three tier badges: actual data routing, lifecycle and access control must pass. Record the exact files changed and evidence in CUTOVER_PROGRESS.md before quota interruption.

### P1 — Remaining functionality
Fix geocoding 503 and later location regressions (Photon/Nominatim; distinguish external failure from code defects; no fake coordinates or validation bypass). Fix SeaweedFS upload/signed upload/download/metadata/deletion and tenant isolation; preserve Supabase Storage. Complete all remaining Admin, Client and Shipper API families and UI menus using Online behavior as reference. Verify RBAC, auth, orders/deliveries and state transitions, realtime, AI, dynamic provisioning and Studio. Run focused tests before full E2E, all three TypeScript checks, relevant contracts and full cross-portal workflows for all tiers. Verify actual database changes and negative access tests.

### P2 — Final dual-mode regression and evidence
Run Online -> Docker -> Online through normal launcher, stop prior portal processes, test correct provider selection and session isolation. No automatic data migration or cross-backend business reads/writes. All A01–A33 remain mandatory under the latest bounded verification contract; include acceptance evidence for tenant inventory reconciliation, tier-aware Store Management and backward compatibility. Provide matrix Feature | Supabase Online | Docker Regular | Docker Pro | Docker Enterprise | exact test evidence, with PASS/FAIL/BLOCKED/NOT TESTED. Include tenant mapping and actual DB routing evidence. No applicationParity:true or full-cutover claim without passing runtime evidence. Health checks and unit tests alone do not certify parity. Update CUTOVER_PROGRESS.md immediately after meaningful changes with exact command/exit code, confirmed cause, next actionable step, and both backend statuses. Minimize repeated scans/builds, preserve work and continue independent fixes if external blockers arise. Start implementing now, not another lengthy planning session.

---

# HISTORICAL REQUIREMENTS AND ACCEPTANCE CRITERIA (retain; current checkpoint above takes precedence)

# GREENPLUS — FIX LIVE ADMIN DOCKER FAILURES; COMPLETE PORTAL CUTOVER

## 0. NEW LIVE FAILURE — HIGHEST PRIORITY (supersedes historical E2E checkpoint)

The user has now manually started Docker mode and reached `/settings/stores`. Next.js is ready, the page returns 200, and `/api/auth/session` returns 200 (this alone does not establish authorization). Actual Admin requests fail. This is a concrete application migration defect, not a startup, seed, port, or infrastructure task. Do not rerun the old three-minute commerce E2E as your first action. Do not restart architecture work.

Observed live requests:
- `GET /api/stores` → 500 (repeated).
- `GET /api/users` → 500 (repeated).
- `GET /api/users/me` → 500.
- `GET /api/permissions/me` → 500 (repeated).
- `GET /api/activity/stream` → 400; investigate independently; its cause is not established by the trace.
- `GET /api/auth/session` → 200; `GET /settings/stores` → 200.

Exact confirmed stack for stores:
```
web-admin/src/app/api/stores/route.ts:15 GET
 -> web-admin/backend/core/manager-scope.ts:17 portalActor
 -> web-admin/backend/core/supabase.ts:53 proxy get
 -> buildBusinessClient (line 31)
 -> supabaseConfig (line 8)
 -> packages/supabase-shared/src/backend-provider.mjs:34 assertSupabaseOnlineBackend
Error: Supabase Online data access is disabled while GREENPLUS_DOCKER=true; use a certified canonical Docker transport.
```

The guard is correct. KEEP it. Do not allow Supabase Online access, set fake Supabase URLs, change Docker mode to false, catch and return empty arrays, return fake permissions, or bypass authorization. The other failing routes may share this dependency, but inspect their actual traces before asserting that they do. Fix the shared actor/permission/tenant-scope path first, then all consumers. A working order flow is not proof that Admin settings, user management or other menus work.

### Immediate implementation sequence (execute now)

1. Preserve worktree and latest user logging/scrolling/clipboard changes. Read `git status --short`, `git diff --stat`, relevant diffs and current code. Reuse existing running Docker portals if their mode and ownership are verified. Inspect current persistent logs under `logs/workspace/` and Next development logs; do not print secrets. The user already has a working startup and demo identity; do not reset or reseed indiscriminately.
2. Read `web-admin/backend/core/manager-scope.ts`, `supabase.ts`, the five failing routes, their middleware/services/repositories, and the working canonical Admin order/delivery authentication path. Inventory every caller of `portalActor` and its related manager-scope helpers. Read existing canonical identity/session, catalog registry, RBAC and permission contracts; reuse them rather than adding a second identity provider.
3. Implement a provider-aware Admin actor/scope helper that resolves the actual authenticated Docker session, active user, role, permissions, allowed store IDs and tenant membership using canonical Identity/Catalog. Preserve existing Online semantics. Use server-side verified identity, not request-supplied role/store claims. Preserve distinction between system Admin, store Manager and Employee according to actual existing policy. Deny access by default; return appropriate 401/403/404 for invalid or unauthorized requests, 503 for unavailable dependencies. Do not turn legitimate backend failures into success. Do not expose password hashes, tokens or service keys.
4. Implement and connect Docker paths for `/api/stores`, `/api/users`, `/api/users/me`, `/api/permissions/me` and `/api/activity/stream` using actual data and existing contracts. Determine correct authoritative store/identity/tenant source from current schema; do not invent tables or duplicate identity records. Preserve response shapes, filters, pagination, CRUD and status semantics consumed by the UI. For stores, verify supported provisioning/update flows using catalog routing; for users, verify supported roles/membership management; for permissions, return effective authorized permissions; for activity, verify the existing stream protocol, authentication, tenant filtering, lifecycle and underlying data/event source. A valid stream request must work; malformed/unauthorized requests should still be rejected. Do not replace realtime with fake data or suppress error banners.
5. Run targeted authenticated HTTP probes using existing local demo credentials from `docker/three-tier/demo-credentials.json` without printing them. Use real sign-in and session cookies, actual store context and query parameters from the browser. Verify successful response shape AND actual DB data, not only HTTP status. Test unauthenticated, wrong role, cross-tenant, invalid store, and unavailable backend behavior. Verify supported mutations in isolated synthetic fixtures and actual database side effects. Apply reviewed additive canonical migrations only when needed, preserve volumes and Online data.
6. Open Admin in the browser; log in and exercise `/settings/stores`, the existing users/permissions UI, activity stream and Admin dashboard. Verify populated real data, appropriate role-based controls, working supported mutations, no unexpected 4xx/5xx, no unhandled errors, no Supabase guard violations. Inspect network requests and server logs. If a request still fails, fix its actual call chain. Add repeatable regression tests for these routes and shared actor helper (both modes), then execute them. Do not simply increase timeout or adjust assertions to make tests pass.
7. Audit ALL existing pages and API routes in Admin, Client, Shipper, including nested and dynamic routes and shared helpers. Prioritize Admin common identity, store selection, permissions, dashboard, product/category/inventory, orders/delivery, staff/customers, promotions and other existing menus. For each route record actual provider and dependency chain, required role, read/write operations, implementation status and test evidence. Migrate every remaining required Online-only path to the canonical Docker provider; do not stop after fixing the five visible endpoints. Preserve Online mode. Avoid indiscriminate rewrites or generic unrestricted SQL endpoints.
8. Run per-portal smoke/functional tests for every existing menu and supported core operation, then the existing full cross-portal commerce E2E and remaining acceptance tests below. Test Regular/Basic, Pro, Enterprise isolation. Verify no Docker business request contacts Online. Complete Storage, realtime, Studio, AI and Online regression as previously required.

### Mandatory additional acceptance (cannot be replaced by commerce E2E)

| ID | Required runtime evidence |
|---|---|
| A16 | Admin `/settings/stores` loads actual canonical store data; `/api/stores` succeeds for authorized users and supported changes persist with proper tenant scope. |
| A17 | `/api/users`, `/api/users/me`, `/api/permissions/me` return real authorized data; existing user/role workflows work; negative RBAC tests pass. |
| A18 | Valid `/api/activity/stream` works with correct existing protocol and tenant authorization; explain and resolve the observed 400 if caused by a valid UI request. |
| A19 | All existing Admin menus and their underlying API calls are checked in Docker; no required Online-only routes, unexpected HTTP failures or fake empty-success responses remain. |
| A20 | Shared actor/manager-scope and all consumers have provider-aware tests; cross-tenant denial and Online regression verified. |

Do not report completion based on startup, successful login, Client checkout, isolated RPCs, or one passing commerce E2E. These new failures prove that coverage must extend to the full Admin application. Prioritize targeted implementation and tests over writing reports. Update `CUTOVER_PROGRESS.md` after each verified fix. If interrupted, leave the exact next failing route, relevant files, commands, exit codes and evidence. All prior acceptance criteria still apply.

## 1. Mission: continuation, not a restart

You are taking over an interrupted Copilot implementation in `F:\2026-2027\GreenPlus\GreenPlus`. The previous agent made substantial uncommitted changes. Treat the current worktree as the implementation baseline, not as disposable output. The user has no time for another partial cutover or a new architecture proposal.

The required outcome remains: root `npm run dev` with `GREENPLUS_DOCKER=true` runs all three actual portals on canonical Docker providers, and `GREENPLUS_DOCKER=false` preserves the existing Supabase Online implementation. No source edits are needed to switch modes. Restart is acceptable; automatic data migration is not implied. The existing startup gate must validate actual prerequisites; do not restore its old unconditional rejection. Never fake parity or bypass security.

Before editing: read this file, run `git status --short`, `git diff --stat`, `git diff --check`, inspect relevant tracked and untracked changes (including the new E2E spec), and inspect existing runtime/test artifacts. Do not reset, clean, stash, checkout over, revert, or overwrite another agent's work. Do not delete untracked files, persistent volumes or existing data. Do not reapply failed patches verbatim; read current definitions and edit their actual shape. Preserve unrelated changes. Do not print secrets or commit local credentials. If AGENT.md and AGENTS.md both exist, keep their instructions consistent.

## 2. Handover checkpoint and immediate next action

### 2.0 Latest checkpoint — second agent interrupted by AI credits (supersedes older failure descriptions)

The latest transcript (`Pasted text(20261216-163516).txt`, 188 lines) reports that the Client portion progressed through browser sign-in, catalog, cart, selected checkout, buy-now and canonical PostgreSQL verification (line 179). This is reported partial execution, NOT a green full test or proof of all tiers. The final invocation still exited 1 (line 184). Its exact assertion is absent. The agent was investigating Admin sign-in immediately before the final edit to `tests/e2e/docker-full-cutover.spec.ts`. Do not assume the current failure is still Shipper login.

The second agent edited the E2E spec multiple times, including waiting for post-login redirect to avoid execution-context races. It also changed the Shipper login request timeout from 30s to 60s in `web-shipper/src/app/login/page.tsx`, attributing the abort to Next dev cold compilation. Verify these edits and the claimed cause; longer timeouts alone are not proof of a fix. It investigated Admin dashboard summary repository, store-fetch, identity and gateway errors; no verified dashboard implementation fix is recorded. A direct `/api/products` probe returned 200, but earlier intermittent catalog errors were investigated. Most command output is absent. The run suffered repeated AI-provider capacity HTTP 503 errors and ultimately exhausted AI credits; those errors are distinct from application responses. No new full parity, Online regression, Storage, Studio or AI acceptance evidence was recorded.

**Historical task (after section 0 fixes):** inspect the latest error-context, trace, `.last-run.json`, current spec diff and portal logs BEFORE rerunning anything. Establish the latest failing assertion (likely in Admin or a later stage, but not proven). Verify running processes and mode; the prior agent canceled/killed a startup task, so do not assume servers remain alive. Use targeted tests of the actual failing route/UI and capture concrete evidence. Warm relevant Next development routes once if cold compilation is demonstrated, distinguish client aborts from gateway/server failures, and keep bounded timeouts. Do not increase timeouts repeatedly, add arbitrary sleeps, skip login, or weaken assertions. Reuse the Client implementation and reported progress; retain full Client coverage in final E2E. Add independently runnable, isolated Admin/Shipper diagnostic scenarios if needed so every fix does not require a three-minute full run. Do not repeatedly create orders in existing user data; use synthetic fixtures. After each focused fix passes, run the full cross-portal spec and complete all remaining acceptance criteria. Record checkpoint after each meaningful fix, not only at the end. Prioritize actual missing implementations over repetitive scans or documentation.


### 2.1 What the previous run reported

These are reported observations from the Copilot transcript, not independently certified results. Verify against the actual worktree and current runtime; most terminal stdout is absent from the transcript, and the final test exited 1.

| Area | Inherited state / required follow-up |
|---|---|
| Root startup | Copilot reported all three Next portals started in Docker mode using canonical gateway, identity, Storage and AI logs. Reuse the new startup wiring; smoke test, do not rebuild from scratch. |
| Client catalog | Copilot reported live Docker product listing/detail and category responses. Preserve and test actual tenant-scoped routes. |
| Identity | Copilot reported sign-in API success for synthetic Admin, Shipper and Client users. Browser sign-in is NOT thereby verified. |
| Tenant data | Copilot reported canonical demo check passed for Regular/Pro/Enterprise; full portal E2E for each tier is not established. Regular is the existing shared/basic naming; use actual registry values. |
| Checkout | Added selected-cart and buy-now transaction RPC paths and portal dispatch; fixed buy-now address lookup hitting Online before Docker branch. Verify behavior and side effects, not merely action presence. |
| Admin orders | Added list/detail/status canonical actions, fixed contract/helper integration; reported schema apply across shared/Pro/Enterprise without resetting volumes or touching legacy PG16. Later fixed Online tenant-scope wrapper on order detail/status. Confirm regression. |
| Delivery | Cross-portal E2E progressed through multiple Admin failures; full Client → Admin → Shipper flow remains unverified. |
| Browser E2E | `tests/e2e/docker-full-cutover.spec.ts` exists or was added; latest invocation explicitly exited 1 after repeated Shipper login UI investigations. Exact final assertion/stack is not present in transcript. |
| Storage/AI/Studio/parity/Online | Presence or earlier checks do not establish final functionality; verify remaining acceptance criteria. |

### 2.2 Reproduce the latest actual E2E failure (older Shipper diagnostics below are historical)

Inspect the existing test, not an obsolete startup failure. Run in PowerShell from repository root:

```powershell
$env:GREENPLUS_DOCKER='true'
$env:GREENPLUS_E2E_APP='client'
node node_modules/@playwright/test/cli.js test --config=playwright.ci.config.mts tests/e2e/docker-full-cutover.spec.ts --reporter=line
```

The `client` test project contains the cross-portal spec; it is not permission to ignore Admin or Shipper. Inspect Playwright config to confirm servers and project selection. If the portals are not running in the right mode, start `npm run dev` in a separate terminal first; verify ports 3000/3001/3002 and canonical gateway 4200. Do not start duplicate processes. Read current artifacts under `artifacts/playwright/client/test-results/` (prior error-context path included `docker-full-cutover-Docker-9a357-erce-and-delivery-workflows/error-context.md`), traces/screenshots and `web-shipper/.next/dev/logs/next-development.log`. Capture the exact last failing assertion and request/response status. Inspect `web-shipper/src/app/login/page.tsx` and `web-shipper/src/app/api/auth/sign-in/route.ts`, browser console, hydration, form validation, pointer interception, cookie/session and redirects as evidence warrants. The previous agent repeatedly probed `#email`, `#password`, password visibility controls, `button[type=submit]`, `/api/auth/sign-in`, and `gp_shipper_session`, including a selector excluding Next dev-tools buttons. Do not assume a locator, hydration, or backend bug without evidence. Avoid repeating the same probes. Use stable accessible form locators; diagnose UI separately from direct API authentication. If a test-only locator is wrong, fix it without reducing coverage. If UI behavior is broken, fix the real UI. Do not force clicks, inject sessions or skip login to manufacture a pass. Password visibility is a separate UI assertion, not a prerequisite for authentication; test it separately if useful without removing genuine coverage.

After fixing the current failure and any remaining browser failures, complete actual Shipper assignment/delivery transitions and Client-visible status. Confirm Admin order detail/status uses canonical identity/RBAC in Docker and the existing middleware in Online. Run the full spec again; do not stop at login. Check cart fixtures are repeatable: the previous agent cleaned only an isolated demo customer/product cart row. Prefer uniquely seeded test fixtures or scoped cleanup; never delete general cart/order records. Do not reuse hardcoded tenant IDs from the transcript; resolve local demo credentials and registry securely.

### 2.3 Inherited implementation entry points to inspect as needed

- Startup: `scripts/docker-dev.mjs`, `scripts/dev-workspace.mjs`, `scripts/docker-ops.mjs`, `scripts/dev-with-docker.mjs`, `scripts/web-mode.mjs`, `scripts/local-core.mjs`, `packages/supabase-shared/src/backend-provider.mjs` and `.d.mts`.
- Canonical data: `docker/three-tier/canonical/{business,gateway,contract,sql,identity}.mjs`; `packages/supabase-shared/src/{canonical-client,canonical-request,identity-db,server-transport,storage-provider,business-api}.mjs` and actual matching declarations. Check action allowlists, types, permission mapping and RPC signatures together.
- Client routes: `web-client/src/app/api/products/route.ts`, `products/[productId]/route.ts`, `categories/route.ts`, `cart/route.ts`, `cart/note/route.ts`, `orders/route.ts`, `orders/checkout-selected/route.ts`, `orders/buy-now/route.ts`, account addresses; `web-client/backend/core/{store-context,request-auth,identity-db}.ts`.
- Admin: `web-admin/src/app/api/orders/route.ts`, `orders/[orderId]/route.ts`, `deliveries/route.ts`, `web-admin/backend/core/tenant-request.ts`, `web-admin/backend/modules/delivery-tracking/canonical-delivery-api.ts`.
- Tests: `tests/{backend-provider,docker-dev,canonical-multitenant,canonical-client-commerce,canonical-swap-continuation}.test.mjs`, `tests/e2e/docker-full-cutover.spec.ts`, `playwright.ci.config.mts`, `scripts/three-tier-canonical-runtime.mjs`.

Use `npm run docker -- canonical up` only when canonical SQL/service changes need application; inspect script behavior first, preserve volumes. Prior checks used `npm run docker -- canonical demo check --apply`; inspect its write scope before rerunning and restrict to synthetic fixtures. Use `docker/three-tier/demo-credentials.json` only locally, never print contents. Verify `applicationParity` and old static E2E-blocked markers after actual tests; do not change them to green prematurely. Use `GREENPLUS_DOCKER` consistently; support legacy `GreenPlus_Docker` only if needed and reject conflicting values.

## 3. Complete remaining application migration, not just the data plane

Audit every application-facing API route, server action, repository, RPC, authentication flow, storage operation, realtime subscription, and direct Supabase SDK access in `web-admin`, `web-client`, `web-shipper`, shared packages and services. Follow actual call chains from UI to persistence. Produce a working coverage inventory and use it as the implementation checklist, not as a substitute for implementation.

For each existing feature, identify its Online implementation, Docker implementation, tenant routing, permission checks, and runtime test. Implement all missing Docker branches and wire them into the real portal callers. Reuse existing code and infrastructure; avoid duplicating business rules unnecessarily.

### P0: verify inherited implementations and fix remaining gaps

- Client product and category browsing: listing, details, search, filters, pagination, price/stock, media rendering, and tenant/store scoping as applicable.
- Cart: read, add, update, remove, selected items, totals and stock validation.
- Selected-cart checkout: submit only selected items, correctly preserve unselected items, and ensure totals, inventory and order creation are consistent.
- Buy-now checkout: direct purchase with correct product/variant, quantity, price, stock and customer details; no unintended modification of unrelated cart items.
- Checkout dependencies: address, shipping, discount, payment and other existing integrations as supported by the current application. Preserve existing payment semantics; do not fake a successful external payment.
- Order lifecycle: customer order history/detail, Admin order management, Shipper assignment, delivery status and cross-portal visibility.
- All remaining portal APIs discovered in the inventory, including Admin catalog/inventory/store management and Shipper operations wherever implemented in Online mode.

Complete transactional behavior, validation, concurrency safeguards, permissions, tenant isolation and error handling. Verify side effects in the correct canonical database/schema, not merely HTTP status codes. Preserve the current UI and API contracts unless a necessary compatibility fix requires a change.

### Provider requirements

Online mode: existing Supabase Online shared database/shared schema architecture with tenant isolation.

Docker mode: canonical PostgreSQL 17 with Catalog DB, Basic shared database/shared schema, Pro separate schemas, Enterprise separate databases, dynamic provisioning and correct request-scoped routing. Use independent authentication/session/MFA/RBAC, SeaweedFS storage and independent realtime services as required by the existing GreenPlus design.

No Docker business request may silently fall back to Supabase Online. Audit direct SDK calls in browser code as well as server code. A shared helper that still contacts Online is not a Docker implementation. Keep legitimate explicitly configured external integrations (e.g. payment/AI) separate from backend provider selection.

## 4. Storage, database observability and AI

Verify real image/video upload, retrieval, rendering, replacement and deletion for existing media features in both modes. Include tenant-scoped object keys, authorization, content types, metadata references, persistence and video range requests where applicable. Verify media survives restart and is retrieved from the selected provider. Do not store provider-specific absolute URLs where portable references can be used safely.

Supabase Local is an observability/admin tool, not a third business backend. Configure Studio/Postgres Meta to view actual GreenPlus Three Tier data where supported. Use pgAdmin for additional databases if Studio cannot support them directly; document the limitation. Do not create duplicate canonical business data. Preserve Studio port 54323 and portal ports Admin 3000, Shipper 3001, Client 3002 unless a demonstrated conflict requires a change.

Inspect the `ai-assist` service: Compose declarations/profiles, image build, startup, logs, network, dependencies, healthcheck, endpoints, model/provider configuration and real request/response. Ensure it appears in GreenPlus Services when enabled. Do not report AI functional based on container existence alone. Missing external credentials must be reported, not fabricated.

Preserve the three Docker groups: GreenPlus Three Tier, GreenPlus Supabase Local, GreenPlus Services. Avoid duplicate services and conflicting ports. Never delete persistent volumes or reset existing data as a routine troubleshooting step.

## 5. Mandatory continuation order

1. Capture the current worktree and latest failing E2E artifacts; verify existing changes without reverting them. Reuse running processes if their mode and revision are correct. Start with the latest actual failing assertion identified in section 2.0, not the historical Shipper failure.
2. Fix the smallest demonstrated root cause and rerun the focused test, then the relevant cross-portal smoke path (see latest test budget). Continue through all subsequent failures. Do not reimplement the startup, catalog or checkout work unless actual evidence requires a correction.
3. Audit remaining portal call chains, close missing implementations, and extend runtime coverage across all three tenant tiers. Check actual database side effects and tenant isolation.
4. Verify storage, realtime, identity, Studio and AI; run Online regression and mode-switch checks. Update parity evidence only after tests actually pass.
5. Run bounded final functional verification, save resumable checkpoint and concise delivery report. No premature handover while actionable code/test failures remain.

Use a focused diagnostic loop: capture exact error -> inspect relevant call chain -> patch -> targeted test -> small dependent regression. Avoid repeated equivalent browser probes, repeated broad searches, and long full-suite reruns before isolating the failing assertion. Do not ask for approval for routine edits or non-destructive local tests.

## 6. Release acceptance gate (all applicable checks required)

| ID | Required evidence |
|---|---|
| A01 | `GREENPLUS_DOCKER=true` + root `npm run dev` starts Admin, Client and Shipper without the old unconditional rejection. |
| A02 | Each portal loads and can authenticate using the correct Docker identity provider; protected routes and role permissions work. |
| A03 | Real Client product/category browsing returns correct tenant data from Docker. |
| A04 | Real selected-cart checkout creates the correct order and preserves unselected items. |
| A05 | Real buy-now checkout creates the correct order without corrupting unrelated cart data. |
| A06 | Admin and Shipper can perform their existing order/delivery workflows; Client sees correct resulting state. |
| A07 | Basic, Pro and Enterprise routing and provisioning work, with actual portal requests verified against correct physical database/schema. Negative cross-tenant access tests pass. |
| A08 | Existing image/video workflows use the correct storage provider and persist metadata and objects correctly. |
| A09 | Docker realtime and auth/session/permission workflows operate without Online dependencies. |
| A10 | Remaining existing portal APIs are inventoried, implemented, connected and tested; no required route remains Online-only or placeholder-backed in Docker mode. |
| A11 | Docker-mode business traffic does not contact Supabase Online. Verify via network instrumentation or a controlled test that denies Online access; do not disrupt production. |
| A12 | `GREENPLUS_DOCKER=false` + root `npm run dev` still runs Online mode; representative real workflows pass. |
| A13 | Online → Docker → Online → Docker switching works via configuration and restart without source changes or destructive migrations. |
| A14 | Studio/pgAdmin observes canonical data without duplicate business databases; AI service is verified when required configuration is available. |
| A15 | Targeted changed-code typechecks/contracts and representative real portal E2E/smoke tests pass under latest bounded test strategy. Broader release certification remains NOT TESTED if heavy suites/builds are not run. Parity report reflects actual executed coverage. |

Use isolated test tenants and controlled test data. Do not make live purchases, send unintended notifications, or mutate production data during testing. Use sandbox payment integrations where available and distinguish those from live external verification. For E2E, prioritize actual browser workflows using the repository's existing test framework; direct API checks may supplement but cannot replace them. Record commands, exit codes, test results and meaningful side-effect assertions. A skipped test is not a pass.

## 7. Explicitly prohibited outcomes

- Another infrastructure-only patch presented as cutover.
- Another handover saying `npm run dev` is intentionally blocked while assigning the known migration work to the next run.
- Removing the startup gate without a working Docker runtime and appropriate readiness checks.
- Hardcoding `applicationParity:true`, deleting failure assertions, weakening tests, hiding skipped tests or treating build/lint success as application parity.
- Mocking core business APIs, returning fabricated success, using temporary Online fallback, or testing isolated RPCs instead of real portals.
- Leaving TODOs, stubs, unsupported responses or Online-only branches on required Docker business paths.
- Resetting user databases, deleting volumes, rewriting unrelated features or breaking the working Online mode.

If a genuine external blocker exists (missing credentials, unavailable Docker daemon, inaccessible external service), show the exact failing command/error and continue every independent implementation and verification task possible. Distinguish external blockers from unfinished code: missing Docker implementation, missing startup wiring and missing tests are tasks to fix, not reasons to stop. Never claim full cutover if acceptance criteria are not met.

## 8. Final delivery

Apply the changes in the workspace, not merely suggest code. Provide a concise report with:

- Overall status: FULL CUTOVER VERIFIED only if all required acceptance criteria pass; otherwise NOT VERIFIED with specific evidence.
- Exact commands to configure, start, switch and verify both modes.
- Acceptance table A01–A33 with PASS/FAIL/BLOCKED/NOT TESTED, test evidence and any limitations.
- Actual changes to startup wiring and remaining portal providers, plus changed files.
- Storage, Studio and AI verification findings.
- Changes-only ZIP if artifact delivery is supported; include additions/modifications and document deletions. Exclude secrets, generated dependencies and unrelated files.
- Updated actual `file_system_map.md` according to the latest section 6, and concise operational documentation after implementation. Suggested commit: `feat: hoàn tất chuyển đổi backend Docker` (only if actually complete).

**Final instruction: the deliverable is a running GreenPlus application in both backend modes, not another explanation of why Docker application cutover is unfinished. Work on the startup and real portal paths now, and keep fixing and testing until the acceptance gate is satisfied or a demonstrable external blocker prevents further execution.**

## 9. Interruption-resistant continuation

Maintain a short local `CUTOVER_PROGRESS.md` checkpoint after each verified fix (not a substitute for code): current diff summary, last exact command/exit code, failing assertion/route, confirmed cause, next concrete action, and acceptance IDs with evidence. Never include credentials. If execution limits interrupt you, save this checkpoint before stopping so the next agent can resume without rereading the entire repository. Do not voluntarily stop for a progress report; continue while actionable work remains. Do not declare completion while the latest E2E exits nonzero or untested required portal features remain.
