# GreenPlus independent Control Plane — runtime routing Preview pilot

**NO GO for production switching.** This is a real, opt-in runtime read-routing pilot: Supabase and Docker remain the two existing data providers. The new, third hosted database stores provider registry, active routing configuration, leases, audit and independent administrator membership; Supabase Auth on that separate project authenticates control administrators with password + verified TOTP. Manager/Employee/Customer/Shipper and original business Admin login continue to use the selected business identity DB. No user/business data copying, dual writes, migration, automatic failover or production deployment is included.

The current main deployment remains on fixed GREENPLUS_DOCKER mode when GREENPLUS_CONTROL_PLANE_MODE is unset or fixed. In Preview mode, application requests use a central state snapshot, not the static flag; the old flag is still used by local infrastructure launchers, fixed deployments and explicit diagnostic probes. Preview rejects Vercel Production mode. All four Preview portal projects **must reference the same dedicated control project**. Use isolated business fixtures and no real payment or production data.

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
