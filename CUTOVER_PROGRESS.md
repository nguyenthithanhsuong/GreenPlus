# GREENPLUS V2.0 — CUTOVER & DUAL-BACKEND PROGRESS CHECKPOINT

**Ngày cập nhật**: 2026-12-20
**Trạng thái tổng thể hiện tại: NO GO / CHƯA FULL CUTOVER VERIFIED.** Các PASS bên dưới trước checkpoint này là lịch sử, không phải bằng chứng revision hiện tại.

## Seminar metrics & bounded catalog pressure — 2026-12-21

- Added authenticated Admin metrics page: catalog/fixed/dynamic DB per page PostgreSQL snapshots (connection, transactions, blocks, temp, deadlocks), Docker CPU/RAM/I/O/PIDs, and per-tenant catalog pressure observations. Shared DB numbers are not per-tenant resource use.
- Optional host-only catalog quota; default disabled; verified active tenant before admission; private snapshot not bridged directly. Gateway fixed-window counters are process-local, not full rate limiting. Bounded loopback test and read-only owned Docker DB synthetic probe added; no workload executed on real tenant data here.
- 29 focused and 24 regression Node tests passed; CI static passed. Real Docker/Vercel runtime and full Next build NOT TESTED (snapshot lacks dependencies/credentials). Cutover validator blocked by missing Git metadata. No acceptance certification. Guide: control-plane/SEMINAR_METRICS_DEMO.md.

## Hosted Vercel seminar routing — option A — 2026-12-21

- Owner reported /api/health 200 and /api/ready 503 Provider pilot unavailable;
  exact root cause: old runtimeProviderEnabled rejected VERCEL_ENV=production.
- Owner selected a restricted disposable-data demo on Vercel main. Hosted
  requests now require the independent Control Plane snapshot without either
  custom selector flag. Old local fixed-mode launch commands unchanged; legacy
  local opt-in rehearsal remains compatible. Missing Control DB credentials are
  a 503, not fallback. The same write restrictions, provider pinning, leases,
  MFA, membership and target readiness remain. All four ready/login route
  source entry points verified, including Manager's shared re-export.
- 29/29 focused Node tests, 33/33 provider/bridge/tenant regression tests,
  CI static validation pass. Cutover command exit 1: source ZIP lacks Git
  metadata. No Next build/typecheck or real hosted DB/auth/bridge execution
  (dependencies/credentials/runtime unavailable); no full cutover certified.
- Next owner action: apply patch, remove hosted selectors, verify control-only
  project credentials and SQL, deploy same commit to 4 projects, test /api/ready
  and global /control MFA, then pause/drain/activate with demo fixtures only.
  See control-plane/HOSTED_DEMO.md for rollback. No data/migration changed.

## Environment consolidation — 2026-12-21 (source ZIP candidate)

- All four portal configs, host launcher, AI Docker, web Compose, gateway writer,
  direct Shipper fixture and prewarm now share root .env; OS/CI/Vercel env wins.
- Added strict opt-in env migration dry-run / apply, identical duplicate cleanup,
  backup/rollback, conflict and unsafe public alias checks. Generated Docker
  credentials and DB volumes unchanged. Added explicit Compose feature env allowlists.
- Static inventory: 207 variable names with source paths, no values. Source-level
  verification: 15 sequential Node test files, 86 assertions passed; 4 Next config
  development imports via Node passed (not a Next build); CI static, security audit
  (0 critical / 21 advisory) and immutable 34 migration gate passed.
- Actual user .env values unavailable, no Docker daemon or node_modules. Real Windows
  merge/portal start, Compose runtime, full Next build, D1–D4 and device checks remain
  NOT TESTED; no acceptance cells promoted. Next owner step: npm run env:check,
  resolve conflicts locally, npm run env:merge, npm run dev and smoke both providers.

## ZIP-only continuation — 2026-12-20 (migration 0034)

- Based on owner's latest source ZIP with 0032/0033 and reported passing PG17 fixture; working copy has no Git metadata, Docker or installed workspace dependencies.
- Added tenant-scoped durable AI maintenance jobs including atomic complaint submission/queueing, daily forecast batches, promotion follow-ups, leased claims, bounded retry/backoff and single-transaction result publication. Customer complaint history uses the active commerce-store context. Neither runtime may auto-approve promotions or resolve complaints.
- Canonical control route uses the existing private identity credential plus signed store JWT; Online uses server service-role RPC. The Admin cron remains bearer-secret protected; cleanup runs even with jobs disabled. GPS physical cleanup runs when maintenance executes (not an exact 45-second erasure guarantee); existing read expiry remains separate.
- Fresh local evidence: 100/100 focused Node assertions (41 AI/runtime/routing and 59 schema/migration/transfer), migration static gate, Canonical full-plan (34 migrations/58 tables), fixture JS syntax check. No 0034 PostgreSQL execution, workspace typecheck, physical device, real portal or hosted gate was certified here.
- Next: owner runs disposable PG17 fixture and Admin/Client typechecks first, then Manager/Shipper and approved local/staging migration. Rebuild/restart Canonical gateway as appropriate; configure scheduler explicitly. Central identity revocation propagation, actual background/mobile GPS behavior and integrated role/provider/hosted evidence remain open. No ledger PASS promoted.

## Active checkpoint — 2026-12-20 — Windows worktree resumed

- Current checkout has Git metadata and installed workspace dependencies. HEAD remains `0d66a4e` with the owner continuation patch present in the dirty worktree.
- `node tests/e2e/cutover-postgres-fixture.mjs` completed with exit 0 on Docker Desktop for migration history through 0031. Shared public, Pro schema and dedicated Enterprise DB each verified delivery GPS readback and denial, dispatch fix acknowledgement/replay, separate Customer visibility, off-duty erasure and tenant denial. This was a disposable PostgreSQL fixture. No live portal, device or Supabase staging gate is certified.
- The initial four-way TypeScript run exhausted its 110-second outer budget while competing with the cold PostgreSQL fixture. It supplied no complete typecheck verdict. Rerun cached affected workspaces sequentially or in pairs after the current implementation.
- `node tests/e2e/cutover-postgres-fixture.mjs` then exited 0 through 0033 in all three layouts. The assignment fixture verified that only one concurrent writer could take the fifth slot, a replacement required the expected current assignee, old GPS was fenced, foreign staff/off-duty Shipper were denied, and delivery start consumed reserved stock once without reducing saleable stock again. Promotion approval rejected foreign managers, zero stock and windows beyond expiry, and concurrent identical decisions produced one promotion and one audit record.
- The Manager workspace typecheck exited 0 with the new assignment and delivery handlers. The first combined contract run found an assertion that still inspected the retired inline Canonical assignment guard. The test now checks the shared SQL guard, signed tenant arguments, conflict mapping and extra permission on a combined assignment/status request.
- A bounded synthetic High chat call through `.env.local` reached the configured model with HTTP 200 and returned `hybrid_rag_llm`, exact approved source text and no degradation. A preceding attempt degraded before HTTP. The separate FastAPI Docker probe exited 1 without producing a model result. The successful Node probe used synthetic public FAQ text and made no portal/database writes. Reproduce on current config with `node --env-file=.env tests/e2e/ai-live-model-probe.mjs --allow-live-synthetic`.
- Runtime work includes one dispatch/active-delivery watch, bounded best-effort GPS stop on route exit and explicit stop before profile sign-out. Still open are server expiry/physical retention, central identity revocation at read time, actual phone and two authenticated sessions for both providers, scheduled lease/retry and complaint recovery, and other release gates. No live release cells promoted.

## Active checkpoint — 2026-12-20 — resume after usage interruption

- Baseline is the owner-provided `GreenPlus_Source_2026-12-20.zip` (no Git metadata or installed workspace dependencies). It already contains migration 0031, manifest, Canonical dispatch operations, Shipper profile opt-in, Manager fleet ranking UI and extended PostgreSQL fixture; the prior checkpoint predates those edits. Do not reimplement 0031.
- New patch: shared dispatch ranking rechecks current staff permission, pickup, shipper availability, active delivery count and freshness after routing; six-person straight-line prefilter only, actual road time ranking, deterministic tie-breaks, no fake result. Null-island device observations and route endpoints rejected; Shipper profile explicitly discloses foreground-only sharing and reports accuracy/ack. AI promotion response rejects stale or arbitrarily future start/end windows before persistence. Historical SQL unchanged.
- Re-ran 20 focused Node test files sequentially with a 60-second outer cap: 94 assertions passed, 0 failed, every file exited 0. Includes five new dispatch tests and one promotion-window test. Updated stale tests to inspect current store route, centralized authenticated AI health and 31-migration history. `npm run supabase:migrations:check`, `npm run docker:full-plan`, `node scripts/ci/validate-ci.mjs` and changed MJS syntax checks exited 0.
- `node tests/e2e/cutover-postgres-fixture.mjs` exited 1 before setup: Docker CLI unavailable. Hence 0031 remains unverified on PostgreSQL; prior owner 0030 fixture evidence is historical. `npm run cutover:check -- --json` exited 1 because ZIP lacks Git metadata. No current candidate fingerprint, portal typecheck/lint/build, real geocoding/routing/device or AI model certification. No production mutations, deletions, or dependency installation.
- FIRST next command on owner Windows repo with Docker Desktop running: `node tests/e2e/cutover-postgres-fixture.mjs`. Then `npm run typecheck -w web-manager`, `npm run typecheck -w web-shipper`, and affected Client/Admin typechecks. Reproduce authorized on-duty sharing and off-duty stop with a second Manager/Employee session and owned assignment/customer session, distinct tenant negatives, real HTTPS phone and approved road provider. SQL and gateway changes for 0031 must be reviewed and applied only to disposable/staging targets first.
- Still open: atomic capacity/assignment race enforcement, immediate logout/revocation and stale-location retention rehearsal, background/device requirements, live D1/D2 parity, AI promotion approval stock and expiry lock, due-run/retry persistence, complaint/recipe workflow and actual authorized inference, then other cutover gates. Ranking is advisory, not an assignment transaction. No PASS promoted. Release remains NO GO.

## Active checkpoint — 2026-12-20 — GPS vertical slice

- HEAD `0d66a4e`. The owner-supplied GPS/AI annex and prompt were untracked at baseline. Both root instruction files now reference the annex. Control-plane changes remain intact.
- Added draft migration `0030_live_delivery_fixes.sql` and the updated Canonical manifest. The legacy unqualified GPS writer is revoked from the application role. The new write requires active delivery ownership, trusted tenant membership, capture time and accuracy. The database persists server receipt separately, throttles to five seconds, handles replay without extending freshness, rejects older samples, and clears location on an explicit stop or terminal delivery transition.
- The actual PG17 fixture exited 0 after upgrade through 0030 in shared public, Pro schema and Enterprise database. Each layout verified written accuracy/capture time, replay, explicit stop, terminal cleanup and foreign Shipper, Customer and staff denial. Existing application databases were untouched. This is DB fixture evidence, with no real device or portal certification. The first attempt failed on a missing explicit manager fixture membership and nullable role flags. The corrected run passed.
- Browser work includes foreground opt-in for active deliveries, one dashboard watch, bounded posting and reconnect, Customer polling, scoped Manager/Employee map and search, verified pickup-to-dropoff road geometry, multi-stop routing for selected owned assignments and Canonical availability readback. Device, browser and gateway transport verification is pending.
- Remaining GPS work includes separate consented on-duty dispatch fixes and ranking/capacity enforcement, assignment race and privacy-retention rehearsal, approved real routing/geocoding checks, and hosted/mobile behavior. Continue with bounded Shipper and Manager integration fixtures after the new gateway and migrations are applied only to approved disposable targets.

## Active checkpoint — 2026-12-20 — AI runtime and evidence boundaries

- The AI client now honors explicit `serverless` or `docker` and rejects invalid selection. It bounds response bodies and validates chat, forecast, promotion, complaint and recipe responses. Chat accepts only approved request-scoped source IDs and exact approved answers for knowledge or model-assisted replies. FastAPI no longer requests free-form completions for questions with no approved match. Both external adapters enforce response and time limits. The portal responses expose requested and effective levels and runtime. Admin health requires platform membership and reports validated rules and database access separately from unverified model readiness.
- The existing AI image ran an ASGI smoke fixture against the mounted checkout with networking disabled. The command exited 0 and verified private service-key enforcement, Ridge forecasting of a seeded six-units/day series, the no-history baseline, proposal approval, complaint rules, curated recipes, local retrieval, High fallback and no-knowledge handoff. This run preceded the final exact-approved-answer guard. The image has no pytest, so its direct pytest invocation exited 1. No dependencies were installed or images rebuilt.
- The first combined Node run recorded 76/77 in 7.80 seconds. The failing assertion still expected the pending 0030 migration to behave as already deployed. The corrected test now explicitly requires manual review for pending 0030 and permits a fully applied 0030 history. The all-portals sequential typecheck wrapper timed out after 110 seconds during Client. An isolated Shipper typecheck exited 0.
- Worktree scope includes the GPS SQL/Canonical gateway/portal changes, AI provider response guards, FastAPI and chat tests, both instruction references and checkpoint records. Run `git -c safe.directory=F:/2026-2027/GreenPlus/GreenPlus status --short` for the exact paths. The owner's untracked annex and prompt were present before changes. There were no file deletions, customer database writes, or changes to prior migrations.
- Outstanding AI work includes authenticated D1/D2 workflows across all applicable portals, actual store-qualified inference with an authorized model, current inventory and expiry at promotion generation and approval, due-run/retry/readback for AI jobs and complaints, and cross-tenant persistence negatives. A consented device and approved test addresses/model service are needed for live phone, routing and model evidence. The owner needs to identify the authorized Supabase staging project and device and make approved routing and LLM configuration available on the server before those live checks. Exact values must remain outside the ledger.
- Next GPS implementation entry point is `supabase/migrations/0030_live_delivery_fixes.sql` and `web-shipper/src/app/api/shipper/availability/route.ts`. Add a separate draft migration and authenticated off-duty-fenced dispatch position path before accepting distance-based recommendations. Start by inspecting the existing availability RPC and scope with `rg -n 'gp_set_shipper_availability|gp_staff_delivery_locations' supabase/migrations docker/three-tier/canonical web-shipper/src/app/api/shipper`.

## Active checkpoint — 2026-12-19 — control plane

### Documentation-only handoff

- The checkpoint pass changed only `FILE_SYSTEM_MAP.md`, `CUTOVER_PROGRESS.md`, `docs/cutover/ACCEPTANCE_MATRIX.md`, `docs/cutover/CONTROL_PLANE_DEMO.md` and `docs/cutover/DELETION_MANIFEST.md`. The worktree had 172 status entries with normal untracked-directory grouping immediately before this pass. This includes pre-existing owner changes. Nothing was deleted.
- The gate fingerprint below belongs to the last tested snapshot. Documentation edits can change the next fingerprint. No gate or expensive validation was rerun for this handoff.
- First resume command, from the repository root in PowerShell: `$env:GREENPLUS_DOCKER='true'; node scripts/docker-dev.mjs --portal=manager`. Use the authorized local Manager fixture and then run the exact browser command at the end of this section. Check store access and control-plane denial before changing reassignment or revocation logic.
- Implementation remaining includes Manager business module separation, durable assignment/revocation and delete fencing, verified service actions and provider rollback, current container parity, unfinished business subflows and hosted/device certification. These remain open independently of access and credential blockers.

- Baseline HEAD `6f7c009` with pre-existing four-portal edits and an untracked Manager workspace. Use `git -c safe.directory=F:/2026-2027/GreenPlus/GreenPlus status --short` to see the current dirty paths. Git trust was scoped to the command.
- The existing release gate now requires CP01–CP12 and distinguishes both four-container modes from D3/D4. `npm.cmd run cutover:check` exited 1 in 10.15 s with 110 NOT TESTED and 0 INVALID on the first control-plane checkpoint. No evidence rows were promoted.
- Admin sign-in, session verification, tenant scope and role-based permission grants now share the platform membership query. The Admin source page reads the selected provider and readiness without a client-side switch. Canonical store deletion now rejects unavailable routing, missing counts and business dependencies before the delete RPC. Atomic delete across control and tenant databases still needs explicit lifecycle coordination and a disposable fixture.
- Seven bounded Node runs passed 48 assertions across the evidence, source status, legacy gateway, upgrade, Canonical role and staff contracts. The first Admin typecheck exited 0 in 53.8 s, before the source page and deletion edits. Repeat both staff typechecks after the next change.
- Read-only Docker inventory required elevated Docker pipe access. The four existing portal containers had the correct published ports and returned HTTP 200 from both probes. Host dev ports 3000–3003 refused connections at probe time. Canonical gateway, REST and fixed PostgreSQL containers were stopped. The probes certify neither authenticated workflows nor the current source candidate.
- The Canonical override now joins the existing edge network and uses the fixed internal gateway hostname. Both Compose config modes exit 0. Role and provider checks now reject wrong-provider container readiness. The infrastructure inventory successfully read existing Docker state without any mutation. The dashboard and provisioning changes still need an authenticated UI and fixture lifecycle run.
- `node tests/e2e/cutover-postgres-fixture.mjs` exited 0 in the disposable PostgreSQL 17 container and verified migrations 26 → 29, transactional cancellation, routed checkout and the 0029 SQL payment/refund-queue assertions on all three layouts. The fixture removed its own network-isolated container. This run did not call MoMo or VNPAY.
- The existing Shipper image returned 307 to `/login` for anonymous `/scan` and `/support/live`. The page-security contract now recognizes parenthesized JSX returns and covers live support. All four `tsc --noEmit --incremental false` commands exited 0 in 24–41 s before the shared staff middleware and Store Management refresh edits. Repeat the two staff checks on the latest files.
- The first D2 launcher attempt resumed four owned databases and two owned REST services before the 85 s probe budget expired. The retry reproduced a false port collision after Canonical reached readiness. The workspace had copied Docker telemetry ports into Next.js task ports and treated the Canonical gateway as a portal. The fix keeps service port metadata out of the portal bind path, distinguishes foreign provider listeners, and bounds background Docker log history for non-TTY runs.
- D1 local readiness: all four portal identities returned HTTP 200 from health and readiness with `supabase-online` at 134.66 s. Admin had returned 503 when its prior upstream read exceeded 4 s and subsequently recovered. The owned D1 probe tree stopped at 141.85 s. The first D2 all-portal cold route compilation was still running when the bounded probe stopped at 153.04 s. On the warm D2 retry, the runner reused 14 required or optional services without build or pull. The four D2 health/readiness pairs finished with HTTP 200 and `docker-multitenant` at 58.93 s, the public Client store API returned four rows and the Admin infrastructure API returned 401 for an anonymous request. The warm probe exited 0 at 73.31 s after stopping its own portal process tree.
- D2 logged-in Admin smoke: the configured localhost origin rejected a foreign portal origin with HTTP 403. The existing local demo Admin then signed in with HTTP 200, read their session and selected Canonical provider with HTTP 200, and signed out with HTTP 200. The local identity read independently confirmed an active Admin role and a matching platform membership row. The runtime did not establish the MFA or other role and tenant requirements. Port 3000 was cleared by stopping only the verified Next.js process tree created by the probe.
- Current source verification: Manager route synchronization reports 101 entries. The single-portal, infrastructure, authorization, diagnostics, migration integrity, CI configuration and release validator tests passed their focused runs. All four portal typechecks passed after the staff route policy move and dashboard edits. Targeted ESLint subprocesses for all four portals reached their 60 s bound without output.
- The Catalog lab now has an explicit Online-only entry and links to its legacy inventory, order and catalog inspectors. Its preference no longer changes business pages. Canonical rejects use of the legacy gateway even if the lab flag is enabled. No historical lab or production data was removed.
- Final gate for this checkpoint: `npm.cmd run cutover:check -- --json` exited 1 in 16.83 s for `sha256:2a99f74051e2205c80e44376610817beda9419968c4ba14610e079f8084ea483`. The 110 required gates contain 651 unverified cells and zero invalid rows. The final 11 focused test files passed 67 assertions. The final staff typechecks exited 0 in 79.79 s for Admin and 46.94 s for Manager. `git diff --check` exited 0 and the tracked deletion list was empty. The one-file ESLint diagnostic timed out while loading the workspace config, before linting.
- Current external configuration check reported the Manager Vercel project ID, hosted bridge token and provisioner URL, and both sandbox providers' credentials missing. Supabase connection settings exist. Staging mutation approval and fixture role accounts still need confirmation. D3/D4 require provisioning the Manager preview, authorized test access to all four Preview origins, and an HTTPS bridge tied to the local Canonical gateway. Device certification requires Android signed test builds and authorized Android/iOS devices.
- Next executable check: with an authorized local fixture, run `$env:GREENPLUS_DOCKER='true'; node scripts/docker-dev.mjs --portal=manager` and in a second shell run `$env:GREENPLUS_E2E_APP='manager'; node node_modules/@playwright/test/cli.js test tests/e2e/staff-portal.spec.ts --config=playwright.ci.config.mts` using the existing fixture credential keys. Then enforce durable Manager reassignment and revocation and extend Canonical tenant deletion with an atomic tenant-side write fence before physical dependency readback. While waiting for external access, finish the shared staff route migration, lab isolation, approved service controls, and current-candidate container builds and parity tests. No tracked files deleted.

## Active checkpoint — 2026-12-18 — changes-only Batch 2

- Baseline ZIP mới do owner cung cấp: GreenPlus_Source_2026-12-18.zip, HEAD c1619b60 với 25 file thay đổi từ agent. Xem `docs/cutover/PROGRESS_REVIEW_20261218_BATCH2.md` để đối chiếu toàn bộ UC, test, A/D/G. Xem PATCH_README và PATCH_MANIFEST batch 2 cùng thư mục để apply/verify.
- UC19/UC43/A04/A05: code mới cùng RPC `gp_checkout_routed` (0028) cho Online + canonical. Fee theo road route + km bands + subtotal sau promotion percentage; FEFO; rollback atomic stock/order/payment; selected giữ item khác; buy-now không tạo giỏ tạm; kiểm tra expected total và replay trước router. Voucher/đổi điểm chưa implement trong batch này.
- 0028 là migration manual mới, 27 file cũ không chỉnh sửa; static migration gate và Docker full-schema plan PASS. Unit/contract/static 150 file: 128 pass, 22 fail (cả 22 cũng fail baseline), 677 assertion pass/28 fail; không timeout. CI static validator PASS; full lint/typecheck/build/E2E chưa chạy.
- Fixture PostgreSQL 17 trong `tests/e2e/cutover-postgres-fixture.mjs` mở rộng 0026→0028, kiểm chứng cancellation và routed checkout thực trên ba layout. Chạy tại môi trường tạo patch báo Docker ENOENT; **chưa xác nhận migration 0028 SQL runtime**. Không apply production hay đổi database/volume.
- Matrix 0 PASS, 98 NOT TESTED, 0 INVALID. Đừng dùng code test thay live evidence. D1 503/timeout, D2 canonical stopped, D3/D4 và mobile còn chưa có evidence mới.
- Resume: (1) owner chạy fixture PG17 như PATCH_README; fix SQL/fixture nếu có; (2) apply 0028 lên staging từng provider đã backup và cập nhật gateway; (3) kiểm chứng quote/checkout/cancel thực, D1 readiness và D2 inspect/resume; (4) đóng các thiếu hụt nội bộ rõ ràng: payment adapters thực, loyalty redemption/settlement, push, scheduler, dispatch/multi-stop, audit replay; (5) full A15/hosted/device gates. Không gắn PASS khi còn thiếu bằng chứng.
- Không có agent chạy nền sau khi tạo patch.

---

## Historical checkpoint — 2026-12-18 15:00 ICT

**Cutover decision: NO GO.** The current acceptance matrix requires live evidence. Baseline Git HEAD `c1619b60a9ef16cbbafb87e8c9d4fa30862b0075` on `feature/sync` was clean. Current changes are listed by `git status --short`. The root patch README and manifest named by AGENTS.md were missing. The pinned manifests and static plan verified all 27 migrations, including 0027. The 17–18 December records below are historical.

- **Release gate / all IDs:** `npm.cmd run cutover:check` exited 1 on the current incomplete ledger. The validator recognized 98 required rows (53 UC, 33 A, 4 D and 8 release checks) with no invalid rows. It validates required scope and role evidence against the worktree fingerprint. Production Verify now checks it after matching the CI commit.
- **UC19, UC43, A04, A05:** Client Online shipping and canonical Docker shipping both called the straight-line quote function. Both now compute the fee using a server-configured OSRM-compatible road route, including the selected-cart and buy-now paths. Missing routing configuration, invalid route data and provider outages reject checkout before the checkout RPC. Browser-supplied distance, coordinates and fee remain outside the scoped canonical action input.
- **Verification:** The bounded focused batch ran 49 assertions across startup, atomic cancellation contract, commerce gateway HTTP contract, fee, routing HTTP fixture, ledger, schema verification and CI checks. All eight files exited 0 with no skips. The public OSRM example used two documented public waypoints and returned 1,888 m over HTTPS through an authorized command. Order and customer data were excluded from that request. Full actual tenant quote/checkouts, rate bands, subtotal-driven free shipping, UI and device runs remain unverified or incomplete.
- **Migration 0027:** The pinned first 26 migrations were applied to the isolated container `greenplus-cutover-pg-c1619b6`, using shared public, Pro schema and a dedicated Enterprise fixture database. The canonical prefix upgrade applied 0027 in each and the real PostgreSQL 17 schema/RLS/RPC verifier returned PASS. This was an isolated test; existing GreenPlus databases and volumes were left alone. The disposable fixture is owned by this session and uses no published port or persistent volume.
- **Runtime and hosted:** Default Docker pipe access returned permission denied. An escalated read-only inventory worked. Canonical gateway, fixed PostgreSQL and fixed PostgREST were stopped; AI and storage were healthy. The configured Supabase public catalog answered HTTP 200 with zero active rows under the anonymous query. Its authorization for staging mutations is unconfirmed. For the source baseline, Vercel Client and Shipper preview inventory found one deployment each, with readiness HTTP 302. Admin inventory timed out within eight seconds. Neither hosted mode is certified.
- **Continue from this checkpoint:** Run the D1 startup probe and verify each portal's readiness provider, then run the D2 launcher inspect/resume path against the existing Compose identities without updates. In Docker, read the fixed and dynamic ledgers before any maintenance. Next commerce work is to trace selected cart and buy-now subtotals into `checkout_cart_with_coordinates` and fee rule storage, then implement transactional promotion-aware free shipping, km bands and shipping idempotency. Follow `tests/canonical-client-commerce.test.mjs` and `web-client/backend/modules/shipping/shipping.service.ts`. Keep paid, in-flight and legacy cancellation paths distinct from the verified 0027 unpaid reservation path.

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

## Confirmed by owner — PostgreSQL fixture exit 0

Owner reran node tests/e2e/cutover-postgres-fixture.mjs and reported normal process completion with $LASTEXITCODE = 0. The log shows migration/schema, atomic cancellation and routed checkout passing on public/shared, Pro schema and Enterprise database. Record this as real PostgreSQL integration evidence for the isolated fixture. It does not certify live D1/D2 API/UI or D3/D4/Android/iOS, so the current release decision remains NO GO.

## Active implementation follow-up — shipping threshold UI

The routed checkout SQL used the promotion-aware free_from threshold, but the Manager form omitted that field and still said the threshold was not applied. Batch 3 adds the editable threshold, keeps 0 as disabled, and displays its current state. Focused shipping/routing/checkout tests pass. Live Admin API update and customer checkout in D1/D2 still need smoke verification.

## Batch 4 — payment lifecycle implementation checkpoint

- Added migration 0029 for tenant-bound MoMo/VNPAY payment attempts, idempotent initiation/events, amount/order binding, provider transaction uniqueness and a durable late-success refund queue. Prior migration 0028 and earlier migrations remain byte-identical. 0029 is manual review (`AutoSafe: false`).
- Added server-only provider adapters/registry, Customer payment actions for unpaid orders, D1 Supabase signed callback/IPN handlers and D2 canonical-gateway callbacks. Client cannot submit amount or confirm payment. Callback identity comes from signed provider payload and the tenant reference; settlement is recorded by the database RPC.
- Verification on this exact patch: 10 focused payment/canonical/migration suites pass **84/84**; `node --check` passes on the modified gateway/business/fixture/export/rehearsal scripts; `node scripts/ci/validate-ci.mjs` passes; migration static gate and full-schema plan pass at 29 migrations / 57 tables. The PG17 fixture was attempted and is **BLOCKED** because Docker CLI is unavailable in this environment. The fixture now prints a direct Docker prerequisite message. This SQL revision therefore has static/contract evidence only, not PostgreSQL runtime evidence.
- **Release remains NO GO.** No authorized provider credentials or real sandbox transaction is available in this environment; callback registration is not confirmed. Provider refund execution and operator reconciliation remain unimplemented. D1/D2 real UI/API sandbox tests, D3/D4, Android/iOS and the many remaining acceptance requirements are still open; ledger cells remain NOT TESTED.

### Admin provider console incremental checkpoint (2026-12-21)
- Owner logs in this turn confirm the previously repaired Gateway healthy, fixed scope and local identity checks passing, dynamic tenants upgraded from 0026 to 0034 while preserving ACTIVE/SUSPENDED. This is not current candidate live evidence.
- New responsive independent control UI separates Supabase business stores and Docker operator inventory; actual Postgres/table/ledger metrics with per-store counts, no fake values. New local operator requires global MFA/membership plus existing identity credential, bridge token, local Docker ownership; optional host-only dynamic maintenance with durable lease/audit. Global create/edit still use existing fixed business Admin as explicitly documented; no raw shell/SQL or production enablement.
- Corrected Gateway image imports, Catalog healthy reuse, migration-count output and canonical/legacy check script split (CI legacy job remains legacy).
- Offline command: `node --test tests/ci-pipeline.test.mjs tests/control-plane-operator.test.mjs tests/control-plane-preview.test.mjs tests/canonical-tier-and-bridge.test.mjs tests/remote-bridge-hardening.test.mjs`: 35 pass, 0 fail. Next.js deps absent; no new live SQL/host/Browser/Vercel evidence. Production cutover remains NO GO.

### 2026-12-21 — Observability incremental checkpoint
Added independent provider detail views, bounded Docker resource snapshot, service diagnostics, explicit rate-limited synthetic AI/Better Stack tests and persisted routing audit; shared Admin/Manager scoped audit polling. No existing modules removed. 38 targeted offline tests passed (Node 24, ~0.63s runner; commands in OBSERVABILITY_PATCH.md). Live credentials/Docker/Next dependencies unavailable; no live acceptance evidence. Previous cutover gate unchanged. Next: apply control-plane/diagnostics.sql in dedicated control project, restart bridge/provisioner, run typecheck/lint/build, validate cases in control-plane/README.md section 7.
