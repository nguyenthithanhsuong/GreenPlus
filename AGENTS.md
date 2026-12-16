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
2. Fix the smallest demonstrated root cause and rerun the focused test, then the complete cross-portal spec. Continue through all subsequent failures. Do not reimplement the startup, catalog or checkout work unless actual evidence requires a correction.
3. Audit remaining portal call chains, close missing implementations, and extend runtime coverage across all three tenant tiers. Check actual database side effects and tenant isolation.
4. Verify storage, realtime, identity, Studio and AI; run Online regression and mode-switch checks. Update parity evidence only after tests actually pass.
5. Run final acceptance suite, save resumable checkpoint and concise delivery report. No premature handover while actionable code/test failures remain.

Use a focused diagnostic loop: capture exact error -> inspect relevant call chain -> patch -> targeted test -> full regression. Avoid repeated equivalent browser probes, repeated broad searches, and long full-suite reruns before isolating the failing assertion. Do not ask for approval for routine edits or non-destructive local tests.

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
| A15 | Typecheck, build, applicable automated suites, real portal E2E and regression tests pass. Parity report reflects actual executed coverage. |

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
- Acceptance table A01–A20 with PASS/FAIL/BLOCKED, test evidence and any limitations.
- Actual changes to startup wiring and remaining portal providers, plus changed files.
- Storage, Studio and AI verification findings.
- Changes-only ZIP if artifact delivery is supported; include additions/modifications and document deletions. Exclude secrets, generated dependencies and unrelated files.
- Updated file system map and concise operational documentation after implementation. Suggested commit: `feat: hoàn tất chuyển đổi backend Docker` (only if actually complete).

**Final instruction: the deliverable is a running GreenPlus application in both backend modes, not another explanation of why Docker application cutover is unfinished. Work on the startup and real portal paths now, and keep fixing and testing until the acceptance gate is satisfied or a demonstrable external blocker prevents further execution.**

## 9. Interruption-resistant continuation

Maintain a short local `CUTOVER_PROGRESS.md` checkpoint after each verified fix (not a substitute for code): current diff summary, last exact command/exit code, failing assertion/route, confirmed cause, next concrete action, and acceptance IDs with evidence. Never include credentials. If execution limits interrupt you, save this checkpoint before stopping so the next agent can resume without rereading the entire repository. Do not voluntarily stop for a progress report; continue while actionable work remains. Do not declare completion while the latest E2E exits nonzero or untested required portal features remain.
