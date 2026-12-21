# GreenPlus independent Control Plane — runtime routing demo

**NO GO for real production cutover.** The owner-approved hosted seminar demo may run on a Vercel deployment labelled Production (main) using disposable data only. See [HOSTED_DEMO.md](HOSTED_DEMO.md) for the current deployment instructions; the original Preview-only rollout notes below are historical and do not override that guide. This is a real, opt-in runtime read-routing pilot: Supabase and Docker remain the two existing data providers. The new, third hosted database stores provider registry, active routing configuration, leases, audit and independent administrator membership; Supabase Auth on that separate project authenticates control administrators with password + verified TOTP. Manager/Employee/Customer/Shipper and original business Admin login continue to use the selected business identity DB. No user/business data copying, dual writes, migration, automatic failover or production deployment is included.

Hosted Vercel demo requests now use the central registry regardless of the Vercel deployment label. All four hosted portal projects **must reference the same dedicated control project**. Local fixed-mode launchers and explicit diagnostic probes still use GREENPLUS_DOCKER. No hosted mode flags are required. The original Preview-only instructions below describe the previous release. Use isolated business fixtures and no real payment or production data.

## 1. Choose the third database
A separate hosted Supabase project is recommended: Postgres + Auth + MFA, accessible by Vercel even when the local PC is off. Do not reuse the current production business project, and do not run the control schema in the local Docker source that it controls. Account/project quotas and availability depend on your plan. A hosted independent Postgres with a separate identity service would also work after implementing that adapter. Vercel runs the portal/API, not a persistent local database.

## 2. Bootstrap the new project (one time)
1. In Supabase create a **new** control-only project. Select an appropriate region. Turn off public user signup in Authentication; use dashboard-created authorized users. Enable TOTP MFA.
2. In the **new** project's SQL editor run `control-plane/bootstrap.sql`. This is deliberately outside the business migrations. Verify `gp_cp_state` initially contains provider supabase-online, version 1, paused false. There are no default admin users.
3. In Authentication > Users create/confirm your own control admin using a distinct strong password. Copy its UUID (not a password or token).
4. In that control SQL editor insert your UUID:
   ```sql
   insert into public.gp_cp_admins(user_id) values ('YOUR-AUTH-USER-UUID');
   ```
   Membership is checked on every control operation. Never expose service_role to the browser.
5. Configure the NEW control variables in your root .env locally (there is still only one application dotenv):
   ```dotenv
   GREENPLUS_CONTROL_PLANE_URL=https://YOUR-NEW-PROJECT.supabase.co
   GREENPLUS_CONTROL_PLANE_ANON_KEY=YOUR_NEW_PROJECT_ANON_OR_PUBLISHABLE_KEY
   GREENPLUS_CONTROL_PLANE_ROUTER_KEY=YOUR_64_HEX_ROUTING_SECRET
   GREENPLUS_CONTROL_PLANE_SERVICE_ROLE_KEY=YOUR_NEW_PROJECT_SERVICE_ROLE_KEY
   ```
6. Generate the independent router key (64 hex characters) locally using `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Save it in root .env and in the four Preview projects as a Secret. Compute its SHA-256 of the **hex string** locally by reading the env file without printing the secret:
   ```powershell
   node --env-file=.env -e "console.log(require('crypto').createHash('sha256').update(process.env.GREENPLUS_CONTROL_PLANE_ROUTER_KEY).digest('hex'))"
   ```
   Insert the returned SHA-256 digest (not the raw router key) into the new project SQL Editor:
   ```sql
   insert into public.gp_cp_router_credentials(singleton,key_hash)
   values(true,decode('YOUR_SHA256_HEX_DIGEST','hex'));
   ```
   The routing credential only authorizes lease acquisition/release. The service-role control secret is **Admin only** and must not be placed into Manager/Shipper/Client project env settings.
7. With root dependencies installed (`npm ci`), enroll control MFA locally. Enter your password using PowerShell's masked input; it is put in a temporary child-process env variable, never into .env or command history. Protect the resulting one-time TOTP enrollment secret.
   ```powershell
   $env:GP_CONTROL_ENROLL_EMAIL = Read-Host "Control admin email"
   $secret = Read-Host "Control admin password" -AsSecureString
   $env:GP_CONTROL_ENROLL_PASSWORD = [System.Net.NetworkCredential]::new("", $secret).Password
   try { node scripts/control-plane-enroll.mjs }
   finally {
     Remove-Item Env:GP_CONTROL_ENROLL_EMAIL, Env:GP_CONTROL_ENROLL_PASSWORD -ErrorAction SilentlyContinue
   }
   ```
   Enter the displayed private TOTP secret into your authenticator, then type the current 6-digit code. Do not screenshot or share the secret. If enrollment is interrupted, inspect/remove only the abandoned unverified factor in the control project's Auth management before retrying. The login requires an already verified TOTP factor.

## 3. Apply patch and deploy safely
1. Start a new branch based on the deployed commit, e.g. `git switch -c feature/control-plane-preview`. Compare the patch manifest against your actual source. Apply changed/new paths to repo root; no .env, lockfile or data is included.
2. `npm ci`; run `npm run typecheck`, `npm run lint`, `npm run test`, `npm run build`. This environment did not have installed Next/Supabase workspace dependencies, so full build and live SQL/Auth verification are pending. Do not deploy to main until verified.
3. In each of the **four** Vercel projects add the control URL, anon/publishable key and router key above. Add the service-role control key only to the Admin Preview project. Also set `GREENPLUS_CONTROL_PLANE_MODE=preview` to the **Preview** environment only. Do NOT put these into production. Existing production settings remain unchanged; use a new branch preview. Use the business Supabase staging credentials in all four previews, preserve per-project account origins and existing business session secret, and point each portal preview URL to the corresponding branch.
4. Configure the same existing Docker canonical bridge URL, identity key, storage credentials/HTTPS origin and AI config in each Preview (see `docker/three-tier/remote-bridge.example.env`). Do not expose raw Postgres, public Docker API, Studio, pgAdmin or S3. The active mode does not start Docker automatically. Keep Docker and outbound tunnel running.
5. Import values, not variable names/placeholder examples; do not add VERCEL_TOKEN to the deployment. Deploy the feature branch to all four projects. The independent control route is `https://<admin-preview>/control`. The original `/login` still logs into the business Admin backend.
6. Once deployed, switching **does not require another deployment** for the four correctly configured Preview API handlers. No environment flag editing for each switch. Fixed-mode deploys do not follow the control registry.

## 4. Demo and verify provider switching
- Open Admin Preview /control, authenticate with dedicated control email/password/TOTP.
- Verify online and Docker DB connectivity (read-only DB readiness, NOT full service parity). Control UI shows current provider, version, paused state, in-flight leases.
- Log in to business portals with existing disposable fixture accounts in the active provider. Test real read paths (products, orders, delivery lists, etc., subject to available data/permissions). DevTools response headers `X-GreenPlus-Provider` and `X-GreenPlus-Routing-Version` identify the trusted routing snapshot; check actual DB data independently, not just headers.
- Pause requests, refresh until lease count 0, select target, activate. Target must pass DB health. SQL locks the singleton row, checks version and rejects activation while leases remain; each API/SSR guard acquires/releases its lease. Starting new business reads while paused returns 503. No automatic fallback on control or provider outage.
- Reload portal pages, clear **business** session cookies/localStorage (not the control cookie) and sign in again using the target provider's own fixture accounts. Do not copy sessions between databases. Review actual data differences. Control login remains independent. Shut down Docker and observe that control stays reachable; pause then activate healthy Online. This changes routing, not data.
- Test a wrong control password, wrong TOTP, disabled membership, missing cookie, cross-origin POST, stale routing version and target unavailable. All must deny; test production/preview isolation.
- A crashed worker or failed release can leave a lease. No timeout silently clears it. To recover, disable/stop **all** participating Preview deployments/clients/workers, confirm no in-flight work or jobs anywhere, pause routing, then inspect `gp_cp_leases` in the dedicated SQL editor. Only an authorized operator may delete verified abandoned leases after this procedure. Never delete leases during live traffic.

## 5. Scope and limitations (do not claim full cutover)
- All normal local-defined API handlers are wrapped and Manager shared re-exports inherit the Admin wrapper. API request snapshots are immutable (AsyncLocalStorage); shared provider clients use the current snapshot. Customer/Shipper SSR identity guards also acquire snapshots. Business mutating HTTP methods other than sign-in/out are intentionally rejected in pilot. Some legacy GET paths can have side effects; signed uploads/payment/cron/stream and known long-running/multi-request operations are blocked, but this is not a database-level read-only guarantee. Use only disposable fixtures. Privileged direct browser paths and async jobs need a full independent audit.
- Even if both stores have identical accounts, do NOT reuse copied session rows. Existing business identity is still provider-specific, not centralized shared identity. Independently authenticated Control Admin is implemented; arbitrary provider adapters, per-tenant runtime reassignment, actual data migration, payment callback/provider binding, write fencing, token/version binding, global business cache invalidation, full realtime/AI/mobile job handling are NOT implemented by this pilot.
- SQL/auth/health tests against real hosted control project, full Next.js compile/build, end-to-end actual Vercel & Docker demos have not run. Unit tests are offline mocks/contract only. No production enablement until these plus all existing release gates pass. Baseline suite failures are recorded in the patch evidence; do not waive them.
- To roll back, stop Preview traffic, remove GREENPLUS_CONTROL_PLANE_MODE from Preview and redeploy at fixed GREENPLUS_DOCKER value. Do not delete control project or business data. Main/production was not changed or redeployed by the patch.

## 6. Admin provider console and local tenant maintenance (incremental patch)
The independent `/control` page now shows both providers without changing business routing. Supabase reads the configured business project's store list; Docker reads the local registered tenant inventory with PostgreSQL version, actual migration ledger, scope topology, business/projected state, per-store product/order/inventory counts, and database/schema sizes (not per-store disk attribution on shared schemas). Each provider has its own connection/error state and pagination. The console refreshes automatically. A stopped tenant's metrics are unavailable, not zero. Docker inventory uses existing Catalog + identity PostgreSQL and the local Docker context; no browser receives keys, arbitrary SQL, or Docker socket access.

### Install after the existing Control Plane Preview patch
1. Merge this changes-only ZIP, checking your manually edited Dockerfile and canonical launcher. Existing migrations and data are not replaced. Run `control-plane/maintenance.sql` once **in the third, dedicated control Supabase project**. It adds a maintenance audit table/RPCs, leaving the existing admin and provider state intact.
2. Keep the existing Preview credentials on Admin; keep the control service role off Manager/Client/Shipper. Use a strong global admin password and MFA; do not expose disposable weak credentials or real data. The host root .env also needs the control URL, anon key, service role key and bridge token. Do not add a second application dotenv.
3. Docker must already be running and verified. Stop older provisioner/bridge processes, then open separate PowerShell terminals at repo root:
   ```powershell
   node --env-file=docker/three-tier/.env scripts/canonical-provision-service.mjs
   npm run docker:bridge
   ```
   Run these in separate terminals. The generated Docker dotenv is only for infrastructure credentials, not an additional web dotenv. The standalone launcher reads root .env itself. Check `http://127.0.0.1:4210/health` and `http://127.0.0.1:4280/health`. Keep the existing secured HTTPS tunnel mapped to 4280. On Admin Preview `GREENPLUS_PROVISIONER_URL=https://YOUR-TUNNEL/orchestrator/v1/provision` and `GREENPLUS_CANONICAL_IDENTITY_KEY`, `GREENPLUS_BRIDGE_TOKEN` must match the host; do not expose pgAdmin through the tunnel. With Cloudflare Access use the existing server service-token env variables.
4. Redeploy Admin **Preview only** and open `/control`. Login with global Auth + MFA. Verify both lists and Docker status independently, including Docker outage and reconnect. No provider switch is required to view either list. Existing other Preview portal builds can continue to use the same routing registry; coordinate their deployment for release.
5. Lifecycle actions default to disabled. For disposable staging data only, after a verified backup and stopping all local/fixed-mode clients, jobs and other writers, set `GREENPLUS_CONTROL_PLANE_OPERATOR=true` **on the local host root .env only**, then restart the provisioner. Pause Preview routing, drain leases, acknowledge the backup/writer stop checkbox, and choose a dynamic tenant. The host re-verifies the actual global AAL2 session and local context; the durable maintenance lease serializes with routing activation. Available operations: suspend active dynamic tenant, update a suspended/provisioned tenant using the existing pinned migration runner, activate a suspended/provisioned tenant through the existing integrity checks. No arbitrary command, SQL, deletion, tier movement, or physical slot override. A suspended tenant stays suspended after upgrade. Wait for the logged success; only then resume routing. In-flight jobs return HTTP 202, not an immediate claimed success.
6. A failed or interrupted job deliberately keeps its maintenance lease, blocking resume/activation. Inspect the local host and prove the exact child process and all writes have ended; examine the actual tenant state, schema history, restore/repair as necessary. Do not erase all leases or assume timeout killed Docker. An authorized operator may release the specific abandoned lease in the dedicated Control Plane SQL editor only after this verification (see section 4). If a job is still marked running after verified termination, change that job to failed with completion time before clearing its associated lease. Keep the audit row. No automatic timeout recovery.
7. Full store creation/editing still uses the existing Admin business forms on `http://127.0.0.1:3000/settings/stores`, with the local portal in fixed Docker mode and a business Admin account. The global console links there rather than bypassing verified business location, manager membership, provisioning and sync workflows. This is not unified global write support. For local pgAdmin the console opens loopback port 5055; raw admin interfaces are never proxied. Basic/fixed store business lock/edit uses the existing form; global lifecycle actions in this patch are dynamic-only.

### Evidence and limitations
Offline focused regression: 35 tests passed (operator authentication and scope, forbidden commands, maintenance conflict/readback, existing routing and bridge, CI contract). No installed Next.js/Supabase workspace dependencies in this review environment, no live SQL maintenance RPC, live Docker operator, browser rendering or hosted Vercel test performed. The owner-provided logs preceding this patch show five fixed scopes and local identity verified at 34 migrations, all four dynamic tenants upgraded with prior activation state preserved. This is historical runtime evidence only. The current candidate is not certified for production; local/fixed-mode traffic is not fenced by Preview leases, so stopping those writers is mandatory.

## 7. Admin observability and store drill-down (incremental patch)
Apply after section 6. Run `control-plane/diagnostics.sql` in the **dedicated Control Plane** Supabase project (not the business Supabase). This is additive: it records explicit synthetic test requests, limits an enabled Global Admin to one request per 20 seconds, and does not write business data. Existing maintenance and routing audit remain separate. Historical attempts are not success records.

- `/control?section=store&provider=online&storeId=<uuid>` reads the independent business project, including scoped exact counts for products, orders, inventory and audit events. A failed count is unknown, not zero.
- `/control?section=store&provider=docker&storeId=<uuid>` reads the actual catalog, tenant scope, projected record and existing migration/version/size metrics. Links from the overview use the explicit provider; no automatic routing change. Shared sizes are not per-tenant disk sizes. Lifecycle still uses the guarded overview.
- `/control?section=services` runs independent checks for hosted business REST/Auth/Storage/audit table, hosted control audit, Docker gateway/identity/catalog/operator/storage, AI rules, all configured Sentry/Vercel projects. The Docker operator returns container state plus a bounded CPU/RAM snapshot (owned running containers only; up to 40 in returned inventory). Since the inventory is paginated, this is not a complete fleet metric. Missing/unavailable values are not synthesized.
- Sentry project access and Vercel project access are not evidence of event ingestion or deployment readiness. Better Stack shows configuration only until an explicit synthetic log is accepted (HTTP 202). Open the provider dashboards to confirm event delivery. Google OAuth and native Supabase Realtime are configuration-only, not end-to-end certified. No raw logs or arbitrary commands, database credentials or upstream response bodies are exposed.
- AI synthetic chat uses fixed non-personal FAQ data, low/medium/high modes, and shows the actual response/runtime. Only `hybrid_rag_llm` is a confirmed model result; retrieval fallback, rules and liveness are not LLM success. This does not test real knowledge persistence or a customer chat write.
- Admin/Manager share `/audit` and the notification feed. Each visible-tab refresh queries the current provider and rechecks permission + Manager store scope (10 second polling). A failed read clears visible results and reports error. This is near-real-time polling, not database push; Preview still blocks long-lived SSE for fencing. Employee retains the existing SSE path in fixed mode. Trigger-based records may have a null actor when the original service-role write lacks verified identity; no invented actor. Existing audit coverage is not every possible business action; system/control records and business records are separate.
- Routing audit on overview reads the latest 50 persisted changes from `gp_cp_audit` every 15 seconds. Existing Docker maintenance jobs remain visible separately.

### Deployment and demo
1. Merge these files after the Admin Provider Console patch; preserve your root .env. Apply diagnostics.sql in the **control** project. Keep server credentials only in Vercel Admin Preview env; never prefix a secret with NEXT_PUBLIC_. Optional Sentry/Vercel per-project API credentials are needed only for their project checks. No new env variables are required by this patch.
2. Stop the previous **bridge and provisioner terminals** with Ctrl+C, not Docker databases. Restart as section 6 (two terminals), and keep your existing HTTPS tunnel. A storage readiness route is now exposed only behind both existing bridge operator credential and storage key. Do not publish pgAdmin, database ports or Docker socket.
3. Run `npm run typecheck`, `npm run lint` and `npm run build` with installed dependencies; run the targeted test command in OBSERVABILITY_PATCH.md. Redeploy the Admin Preview and Manager Preview (both share audit code); other portals remain unchanged, but run the monorepo CI gates before production.
4. Open `/control` and login with the independent Global Admin + MFA. Verify both lists and drill-down; disconnect tunnel to verify Docker is unavailable while Online remains reachable. Reconnect and refresh (no provider switch implied).
5. Open service diagnostics, run checks, test low and high AI, optionally send a Better Stack synthetic log and verify its ID in the Better Stack dashboard. A second explicit request within 20s must return 429. Check Sentry and Vercel dashboard separately. No Sentry synthetic event is automatically sent.
6. In fixed mode using disposable test stores, create/update product, inventory or price in Manager; verify audit row within the next poll on Manager and Admin. Try another store ID from Manager and revoked membership; expect no unauthorized rows. Log out and confirm no new reads. Repeat for Supabase and Docker. In Preview do not attempt business writes (intentionally blocked).
7. Verify pause/routing changes appear in Control audit, and check previous Docker job records. Do not switch production. Full cutover remains blocked pending live migrations, E2E tests and release evidence.


## Seminar tenant metrics and bounded load demonstration
See [SEMINAR_METRICS_DEMO.md](SEMINAR_METRICS_DEMO.md) for configuration, per-database metrics, scoped catalog quota and safe local tests. This is not production-wide rate limiting or resource isolation certification.
