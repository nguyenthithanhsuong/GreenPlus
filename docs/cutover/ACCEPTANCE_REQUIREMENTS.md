# GREENPLUS — BỘ TIÊU CHÍ NGHIỆM THU BẮT BUỘC

**Đây là §§5–9 của hợp đồng AGENTS.md mới. Phải đọc và thực hiện toàn bộ, không phải tài liệu tham khảo tùy chọn.** Không bỏ hàng nào. Cách xác định PASS/BLOCKED và final release gate theo AGENTS.md.

## 5. D1–D4, store tiers, hosted và Mobile

| Gate | Runtime | Required |
|---|---|---|
| D1 | Local 3 portal, GREENPLUS_DOCKER=false | Actual authorized Supabase Online/staging project; shared schema/RLS, no Docker core dependency |
| D2 | Local 3 portal, GREENPLUS_DOCKER=true | Canonical gateway, actual catalog/identity + Basic/Pro/Enterprise data; no Supabase Online business traffic |
| D3 | Actual Vercel-hosted portals Online | Actual authorized HTTPS hosted deploy, not simulated localhost; correct provider, real auth/read/write sandbox according to scope, mobile/public roots |
| D4 | Actual Vercel-hosted portals Docker | Authenticated HTTPS bridge/private transport to this actual local Docker; correlate request and actual correct tenant DB; TLS, sessions, scoped media/realtime/AI/provisioning; offline fail closed |

Use existing scripts/env/config. Expected dev ports 3000 Admin, 3001 Shipper, 3002 Customer, canonical 4200, provisioning 4210, bridge 4280, storage 8340, AI 8100; actual verify, legacy 4100 distinct, pgAdmin 5055/Studio 54323 read-only observability where applicable. Retain modes separate. Vercel cannot use PC localhost/private LAN DNS. Reuse existing tunnel/bridge and service-to-service auth (if unavailable prepare actual config and require approval). Do not expose PostgreSQL, PostgREST raw, Docker socket, pgAdmin, Studio, SeaweedFS admin/S3 credentials or generic SQL/privileged identity endpoints publicly. Provisioning from hosted via narrow authenticated operation with actor, tier, idempotency, lifecycle status. Signed media public/browser URL separate from internal service URL; realtime bounded/reconnect semantics under hosting constraints; no public credential. Verify D4 from real hosted deployment with redacted correlation identifiers and local gateway/DB side effects; local bridge health is NOT D4.

Historical D3 SSO protection / D4 no tunnel or access are candidate blockers only: check current state, resolve access safely with owner. Never bypass SSO or change production setting silently. D4 depends on PC/bridge online; after shutdown restore normal quickstart then bridge, no silent Online fallback. D3 remains independent.

Store management: real Basic/regular, Pro and Enterprise authoritative metadata, filters/counts/details/create choices, correct physical DB/schema, pending/failed/suspended/active states, fixed spare slots separate from business stores. Create each via UI/API, initial manager/settings/membership, duplicate idempotency/retry, physical read-only query, no invisible orphan; reconcile A16 (historical record) using actual registry/identity/projection and state. Edit keeps tier; tier change only safe migration workflow, not overwrite enum. Delete/deactivate approved fixture with dependencies check, rollback/no automatic volume removal. Online CRUD uses own shared model, no mandatory Docker tier. Platform Admin infrastructure visibility, Managers scope restricted.

Mobile: actual existing Customer PWA/TWA and Shipper PWA/TWA; two independent installable apps, manifests/icons/service worker, secure HTTPS origin, correct assetlinks, app IDs and release build. Test standalone launch/auth/refresh/logout, mobile camera scan checksum, geolocation and route/tracking (including permissions denied, reconnect and stale location), proof photo/OTP, push delivery in background/locked device where supported, typed mobile navigation and access control, offline explicit fail (no fake checkout/PII caches), upgrade and no stale session. Test Android and iOS via available PWA platforms, signed Android AAB/APK with real cert/assetlinks and authorized test release per project; Play internal testing when credentials/approval available. No creation of new Flutter app solely to match old plan, no signing key in repo. If real device/signing/store access absent: complete code, run available emulator/browser tests, keep actual device/release gate BLOCKED with exact owner action.

## 6. Implementation queue — work until exhausted, not just this list

Complete dependent paths in this order; adjust fine-grained order if a verified blocker requires it. Every block needs code + verification, then advance remaining rows. Independent work continues while external actions pending.

P0 Baseline, dev startup/cache, DB migration 0027, current failing contract/typecheck/runtime; provider inventory and security/identity/catalog/projection. Preserve working Online and Docker; verify critical portal paths.
P1 Auth all roles, password reset, OAuth/MFA/session devices/permissions, tenant lifecycle & store switching, suppliers/catalog/price/inventory, storage/realtime. Add real test fixtures for distinct tenants at each tier plus unauthorized actor and Online staging.
P2 Commerce and delivery: selected checkout/buy-now/address, shipping road distance & rules, promotion, inventory reservation, loyalty, payment strategy/registry and verified sandbox provider, cancellation/refund/return, COD/online end-to-end, delivery assignment acceptance/routing/proof/failure/reassignment/reconcile, realtime tracking.
P3 Notifications/push + jobs: durable events/outbox, UC30 AI schedule/retraining, UC47 recurring order worker, notification preferences/security alerts/audit replay, delivery/promo push and safe retries. Real execution evidence and restart/idempotency.
P4 Admin/support/customer breadth: dashboards/reports/analytics, moderation, complaints AI, reviews/community, loyalty ranks/earn/redeem/voucher budgets, AI forecast/promo approval/KB/chatbot/GreenCreator; all required role UI paths, both providers.
P5 Mobile PWA/TWA actual end-to-end, D3/D4 secure hosted connectivity and deployment/operator selection/metrics. Resolve external prerequisites in parallel with earlier batches; do not postpone all security checks/hosted-specific design until end.
P6 Final gate/CI/evidence, rollback rehearsal, documentation and clean diff. Reopen any regressed row. A gap in other spec sub-flows/screens/permissions discovered during scan is work, not out-of-scope.

## 7. 53 use cases — minimum acceptance (check full spec subflows/screens/rights too)

For EACH row: find active UI → API → service → selected provider → DB/object/event/external integration; implement missing path on D1/D2, check D3/D4 applicable runtime, verify all relevant roles/tiers plus mobile where required. Test success, persistence/real side effect/reload, permission denial, tenant/ownership leakage, invalid input, relevant race/retry/outage. If row includes several actions, each must PASS; one GET or one happy-path mutation does not pass a multi-action UC. Tests can share one integrated workflow and evidence across rows, not 53 redundant environments.

| ID | Gate nghiệp vụ / điều kiện PASS |
|---|---|
| UC01 | All 5 roles email/password, Google OAuth for Manager/Shipper/Customer, Admin mandatory 2FA (Manager per security policy/required spec), invalid login + rate limiting, refresh/revoke/role guard and sessions in each provider. Real callback in allowed environment. |
| UC02 | Real reset email/link in test mailbox or authorized provider, expiry/one-time invalidation, password changed, old credentials/session handling safe; no account enumeration. |
| UC03 | TOTP enrollment/verify/challenge and recovery/disable per trusted auth policy; invalid/expired/replayed OTP denied; cannot bypass required MFA via API. |
| UC04 | Edit own profile/password, manage device sessions and logout one/all; revoked session cannot access protected APIs; address link; both providers/multi-device. |
| UC05 | Register actual device push subscription/token, opt-in/off preferences per type, real order/delivery/promo push sent to authorized test device in background; dedup, revoked/invalid token cleanup, no stranger notifications; distinguish realtime. |
| UC06 | Light/dark/system UI meaningful across portals and mobile; persist preference, apply after reload and avoid inaccessible contrast. |
| UC07 | Platform Admin create store and default settings/first manager, suspend/activate/delete safe fixture; Basic/Pro/Enterprise physical isolation/provisioning and Online shared lifecycle, duplicate/partial recovery. |
| UC08 | Admin manages Managers, Manager manages assigned Employee/Shipper; create/read/edit/disable/assign memberships, deny unauthorized role escalation, multi-store scopes and revocation. |
| UC09 | Platform Admin manage roles/permission matrix including Shipper; permission updates enforced by server for actual subsequent API access; no manager privilege escalation. |
| UC10 | Authorized store contact/GPS/address/hours/radius/status settings persist and affect operational logic, invalid coordinates/hours denied, no tier mutation. |
| UC11 | Switch current store among authorized memberships; lists/details/actions/reports/cache scoped to chosen store, foreign store denial even if request forged; no stale tenant state after switching. |
| UC12 | Supplier management by authorized Manager and partner approval by Admin, status workflow, store scoping, dependency-safe removal/deactivation and batch association. |
| UC13 | Category list/search/create/edit/delete or business-equivalent dependency-safe retirement; product/catalog effect; cross-store denied. |
| UC14 | Product CRUD incl image/metadata/activation, Employee permission, correct catalog/price/stock/tenant association; no media leak. |
| UC15 | Price CRUD effective periods/active pricing per batch/product, invalid/overlapping price policy, correct authoritative checkout and historical snapshots. |
| UC16 | Batches and expiry, stock-in/out/adjustment/reservation, transaction history, picking/lot/QR checks as spec, no negative/expired oversell, concurrent operations and tenant isolation. |
| UC17 | Staff order list/detail/preparation/picking, lawful state transition, assign/delivery tracking/proof and cancellation/return/refund according to policy; DB effects and Client/Shipper sync. |
| UC18 | Available/authorized shipper distance suggestion from actual coordinates and assignment, enforce capacity/state/membership, avoid duplicate/conflict, reassignment after decline/timeout. |
| UC19 | Manager configure km bands/minimum/free threshold and radius, correct boundary and authoritative routed-distance fee on quote AND checkout; invalid rule denied, external outage honest. |
| UC20 | Platform content moderation approve/reject/remove according to state, web/mobile content and related media, public visibility changes only after authorized approval, audit. |
| UC21 | Complaint queue by role/store; category/priority from real AI, assignment/status/response/resolution, customer sees actual result; durable pending/error behavior if AI unavailable. |
| UC22 | Scoped customer analytics per store and authorized multi-store aggregate; verify counts/sums against known test records, unauthorized filter denied and protect PII. |
| UC23 | Report revenue/stock/customer/store comparison/delivery incl filters/time ranges and actual totals, exports if specified, reconciliation with order/payment/stock ledger, no cross-store data. |
| UC24 | Audit actor/time/entity filters and before/after, authorized scopes, integrity and no credential/PII leakage; sensitive mutation actually records audit in same transaction. |
| UC25 | Configure security alert rules/channel; failed-login burst, unfamiliar device/location events produce persisted alert with rule/severity, dedup and notification/retry; not merely static log viewer. |
| UC26 | Admin safe Command replay/undo of allowed internal action only, preview/current-state/version check, idempotency/compensating action/audit; deny payment, external or irreversible actions and conflicts. |
| UC27 | Manager sees real low-stock/expiry/overstock and demand/stockout forecast from history per product/lot/store, real inference/model evidence and isolated data. |
| UC28 | AI proposed discount/time/reason on real items/lots; Manager accepts/edits/rejects, durable decision and actual promotion created exactly once, expiry and checkout effective-price use. |
| UC29 | Manager CRUD FAQ/policies/KB, scoped conversation log, actual chatbot retrieves revised authorized KB and no cross-tenant leakage. |
| UC30 | Durable scheduled job gathers stock/expiry/order history, executes real model, persists alerts/suggestions and Manager notifications, retraining cadence/version; invoke scheduled due run + restart/retry/dedup/outage evidence, no cron-only placeholder. |
| UC31 | Manager config earning rules/rank thresholds/voucher limits/expiry, scoped access; promotion-voucher stacking policy documented and enforced by actual checkout, invalid overspend denied. |
| UC32 | Shipper switches availability on/off, persisted state, dispatch suggestion respects availability and active assignments, permissions/mobile reconnect. |
| UC33 | Assigned shipper receives notification, accepts/rejects within configured window (atomic), duplicate/late responses denied or idempotent; refusal/timeout returns assignment to safe dispatch queue and other shipper cannot accept. |
| UC34 | Actual map multi-stop order and route geometry/sequence from routing provider/functional equivalent, distance/time reasonable, scoped current stops, recompute when order changes; invalid coords/network errors honest. |
| UC35 | Shipper valid picked-up/delivering/delivered/failed transitions, capture photo/OTP proof per rule with actual scoped storage, required failure reason, COD amount, retry/reassign, invalid/foreign proof denied; Admin/Client persisted sync. |
| UC36 | Contact customer only while authorized delivery; call link or real message flow with correct recipient/privacy/permissions; no arbitrary customer PII exposure after assignment ends. |
| UC37 | Shipper history and collected COD vs settlement ledger; Manager reconciles confirmed amounts, discrepancies/retry/idempotency and audit, payment/order financial state correct (delivered alone not proof of settlement). |
| UC38 | Actual registration + Google sign-up/sign-in, unique user/verification/session and role customer only; duplicate/forged privileged role denied; mobile callback works. |
| UC39 | Real public/authorized catalog/search/category/detail/filter/pagination and price/in-stock per selected store; valid empty/error, promotion display if applied, mobile usability. |
| UC40 | Choose store including nearby by actual location (permission fallback), active/store rules, catalog/price/stock switch and cart isolation; no wrong-store checkout. |
| UC41 | Mobile live camera QR scan, verified source/batch/certificate details and checksum valid/invalid, invalid/foreign/unknown data handled safely; not a text-only field pretending camera. |
| UC42 | Multiple saved addresses with real map search/pin/reverse geocoding/coordinates, default change/delete, ownership/validation, address selection in checkout. |
| UC43 | Real selected-cart checkout preserves unselected items, buy-now preserves cart, authoritative active promotion + road-distance shipping + voucher/points + stock reservation/order snapshots, concurrent/retry idempotent and invalid/foreign/out-of-stock denied. |
| UC44 | Actual COD plus applicable online Payment Gateway via Strategy/Registry + adapter; signed callback/webhook verification, amount/currency/order binding, idempotent transactions, canceled/failed/expired/refund/timeout and reconciliation tested with real authorized sandbox, no client self-confirmation, no real charge. |
| UC45 | Customer own list/detail/order history/status/cancel per policy, payment history/notes, push/tracking, cancellation exactly-once stock/payment effects incl paid/refund/approval workflow as applicable, foreign order denied. |
| UC46 | Actual shipper location updates from device and customer/manager map receives fresh authorized realtime events, reconnect/cursor/staleness/stop sharing after order, foreign order/route denied. |
| UC47 | Create/edit/pause/resume/cancel recurring purchase, due scheduler creates actual order with current stock/price and consented payment policy, pre-delivery notification, retry/skip/outage/idempotency/timezone, no duplicate billing; test at least two cycles or controlled clock. |
| UC48 | Verified customer eligible product review create/edit/remove/read according to business rules, persisted moderation/rating aggregate, media if offered, no duplicate/foreign reviews, mobile. |
| UC49 | Customer creates complaint for permitted order/product, optional attachment, actual AI classification and status/response visible in Admin and Client; denial other owner, outage durable and retry. |
| UC50 | Real customer posts/blog/video/community interactions (create/edit/delete, likes/comments as spec), scoped media and moderation, approved public visibility, own permissions, mobile. |
| UC51 | Real guest/auth chatbot answers product/policy and own order info with grounded context, session scope, no stranger order retrieval or unsafe privileged tools, AI unavailable error, mobile. |
| UC52 | Real GreenCreator recipes/meal suggestions from cart/ingredients, authorized actual catalog ingredient mapping and add missing ingredients to correct store cart (quantity/availability), no invented SKU, mobile. |
| UC53 | View points/rank/history; earning through eligible completed orders and specified community actions, redeem points/voucher during checkout, atomic ledger/limits/expiry, retries/concurrent spend/refund/reversal/reconciliation and scoped data, no client forged balance. |

All listed rows also require actual UI/page/action where specified and role matrix in original spec. If separate feature previously implemented (e.g. group buy, GreenCreator content, existing support, inventory QR) is not enumerated as its own UC, preserve working behavior and test relevant regression. Do not remove features to reach a count.

## 8. A01–A33 technical/functional acceptance — all required

Prior detailed A01–A33 in archived instructions remain requirements. The following is the combined gate for the candidate:

| ID | Required result |
|---|---|
| A01 | Normal Docker root dev starts 3 actual portal runtimes, correct identity and readiness; quick start/cache recovery validated, no unnecessary rebuild. |
| A02 | All applicable roles authenticate correct provider, sessions and RBAC, protected routes denied to wrong user. |
| A03 | Real Client catalog and correct data in all 3 Docker tiers, public/own scope. |
| A04 | Selected checkout creates real correct order and preserves unselected items, stock/payment verified. |
| A05 | Buy-now independent cart and correct order stock/payment. |
| A06 | Full actual Client→Staff→Shipper→Client COD lifecycle plus failure/retry; DB and realtime. |
| A07 | Create/verify/edit/deactivate/delete isolated fixture each tier, actual physical isolation, cross-tenant negative tests, safe failure/retry. |
| A08 | Both provider media image/video upload/get/range/delete as applicable, CORS/signed URL/MIME/path/auth/expiry, DB metadata. |
| A09 | Actual Docker realtime/outbox and auth/session/permission independent from Online. |
| A10 | Inventory all active API routes and UI menus on all portals, no required Online-only placeholders in Docker or missing Online counterpart. |
| A11 | Instrument network/controlled unavailable wrong-provider; Docker business traffic never calls Online; fail-closed negative. |
| A12 | D1 starts with GREENPLUS_DOCKER=false, actual Online auth/read/write staging and business regression without local Docker dependency. |
| A13 | D1→D2→D1→D2 via operator configuration/restart, correct process/session/cache, no source edit/destructive migration. |
| A14 | Canonical actual DB observability (Studio/pgAdmin as applicable), storage/AI/readiness/service metrics; no duplicate business DB or secrets. |
| A15 | Final unit/contract/typecheck/lint/build/integration/DB/E2E/CI and scoped performance verification pass on candidate; no skips misreported. |
| A16 | Reconcile historical partial synthetic store from actual state; registry/identity/UI/physical target consistent, no hardcoded ID repair or deletion. |
| A17 | Users/me/permissions/roles APIs and actions scoped correct, role revocation and negative tests. |
| A18 | Real canonical outbox event after commit received authorized portal, ordering/reconnect/retry/tenant denial; no event on rollback. |
| A19 | All Admin functional menus perform actual required reads/writes, not just HTTP 200/page render. |
| A20 | Role, membership, ownership and active tenant checks across providers/roles/tiers and jobs, foreign IDs denied. |
| A21 | Admin Store Management shows accurate tiers/isolation/provision status/badges/filter/count/detail/empty/error. |
| A22 | Add Store each tier actual create/provision/initial settings/manager and retry/no duplicates, UI & DB evidence. |
| A23 | Registry/identity/schema/db/active store list reconcile; fixed spare slots separate; safe retry and A16. |
| A24 | Actual Online list/search/create/edit/deactivate/allowed delete within authorized fixture, no forced Docker tier/infra dependency. |
| A25 | Manager/Employee only correct store scope, Admin-only infra, edit preserves tier, no unsafe migration, responsive UI. |
| A26 | D1 and D2 explicit provider paths verified for all portals, data/session isolated, no implicit fallback. |
| A27 | D3 actual authorized Vercel Online per §5; no local simulation credited. |
| A28 | D4 actual Vercel Docker via secured HTTPS bridge, real portal/tenant read+safe fixture mutation with correlation, media/realtime/AI/negative/outage. |
| A29 | Inventory all required AI services and actual inference for each required transport/model, real portal callers/role scope across applicable D1–D4, optional failure behavior. |
| A30 | Existing FILE_SYSTEM_MAP.md updated from actual files/commands/config/runtime; paths/ports/links tested, source/feature mapping and provider flow. |
| A31 | Small bounded real UI/API+DB workflows prove both backend parity across roles/tiers; no hang, no destructive fixtures, results traceable. |
| A32 | Tier-aware Store list/create in Docker and functionally correct Online path; hosted variants where required. |
| A33 | Wrong backend/outage/auth failures fail closed, no secrets, no unauthorized deploy/production change, backup/rollback/recovery rehearsal and runbook verified. |

## 9. Additional test scenarios that cannot be hand-waved

- Integrated Commerce workflow using dedicated test customer and staff: setup price/stock/promo/voucher → map address → selected checkout or buy-now → COD/sandbox online payment → assignment/accept → multi-stop/proof/tracking → completion/COD reconciliation → earned/redeemed points → review/complaint. Also cancellation prior to assignment, failed delivery/reassignment, paid cancellation/refund according to policy, provider webhook retry/out-of-order, stock and ledger balances after transaction. Repeat actual core lifecycle on D1 and each D2 tier; focused route/boundary checks for remaining variations. Hosted D3/D4 representative real parity workflows with safe isolated staging fixture, no production mutations.
- At least two distinct tenants (including isolation between two tenants sharing Basic schema and across tiers); use users with same semantic roles/different IDs, tenant A actor requests tenant B objects including nested IDs, forged params, signed media, aggregates, stream, job targets, admin-only operations and revoked membership. Pro and Enterprise actual routed DB queries, not mock. 
- Actual proof of scheduler/event side effect: controlled clock/job trigger then scheduled worker picks due tasks, locks/dedup, persists correct effects, restart/retry no duplication, dead-letter/error recovery; run both providers. Replay/undo tested allowlisted action and denied irreversible action. Alerts and notification delivery separate.
- External tests: authorized Google OAuth callback/TOTP/reset email; real payment sandbox signed webhook/test charge, push test device, routing provider route, AI genuine response, HTTPS Vercel endpoints, mobile device. Use test IDs, sandbox accounts and minimal quota; never fabricate credentials/responses or use real customer data. For integration without access, complete implementation/tests with mocks for contract but mark runtime BLOCKED, specify exact key/config/owner action, and resume when available.
- Existing migration static, SQL/pgTAP, RLS tests, storage tests; fresh DB and old→new migration+rollback, partial provisioning recovery; verify backup restore in isolated environment. No production data copy without approval.
- UI browser real actions, not just response codes, page shells or synthetic snapshots: meaningful controls, validation, mutation, persisted view from subsequent read, user toast/error, role navigation. Mobile-specific actual device or authorized emulator, distinguish real push/GPS/camera from simulator.
- Observability CI/CD: check secret scanning, logging/sanitization/error recovery, Sentry/Better Stack or actual equivalent (nonsecret test event where authorized), migrations checks, CI config jobs and real run evidence, no pretending local dry run is remote deployment. Measure representative tenant query and dev warm-start performance; identify bottleneck and fix without unsafe cache reuse.

