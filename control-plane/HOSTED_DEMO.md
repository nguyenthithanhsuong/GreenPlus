# Vercel hosted demo — Control Plane without mode environment flags

Owner selected option A on 2026-12-21. The deployment labelled Production
(main) may be used for the seminar with **disposable demonstration data only**.
This is the old restricted runtime routing pilot made independent of Vercel's
deployment label; it is not production cutover certification.

## Apply

- Stop/demo-isolate previous deployments and all active business writers before
  changing routing; confirm no payment/cron or real customer traffic.
- Apply this ZIP after the independent Control Plane, provider console and
  observability changes-only patches. Preserve local dotfiles, DBs and volumes.
- In the separate hosted control Supabase project, verify bootstrap.sql,
  maintenance.sql and diagnostics.sql have been applied. Do not rerun existing
  SQL blindly. In the SQL Editor, the following read-only checks are safe:

  ```sql
  SELECT provider, version, paused FROM public.gp_cp_state;
  SELECT COUNT(*) AS leases FROM public.gp_cp_leases;
  SELECT COUNT(*) AS router_credentials FROM public.gp_cp_router_credentials;
  ```

  The initial provider should be supabase-online and not paused, and the
  restricted router key digest must match the configured secret. Do not clear
  active leases or modify routing state directly in SQL.
- Ensure an enabled Global Admin exists in this control project's Auth and
  gp_cp_admins, with a strong password and verified TOTP. See README.md for
  bootstrap and enrollment. The business login /login is not this account.

## Vercel configuration (four projects, same environment)

Use the same dedicated control project and router credential on all four
projects. Keep Vercel's automatically exposed system env values. Do not set
VERCEL or VERCEL_ENV yourself. The deployment label is not a routing selector.

Remove these custom variables from **both Production and Preview** in all four
projects if present: GREENPLUS_CONTROL_PLANE_MODE, GREENPLUS_DOCKER,
GreenPlus_Docker, GREENPLUS_BACKEND. They are unnecessary for the hosted demo.
A stale mode or Docker flag cannot override a hosted request snapshot.

| Key | Scope / value |
|---|---|
| GREENPLUS_CONTROL_PLANE_URL | All four; separate control .supabase.co URL |
| GREENPLUS_CONTROL_PLANE_ANON_KEY | All four; control project's public key |
| GREENPLUS_CONTROL_PLANE_ROUTER_KEY | All four; restricted 64 lowercase hex secret |
| GREENPLUS_CONTROL_PLANE_SERVICE_ROLE_KEY | Admin only; separate control project's server secret |
| NEXT_PUBLIC_SUPABASE_URL | All four; isolated business demo project URL |
| NEXT_PUBLIC_SUPABASE_ANON_KEY | All four; business public key |
| SUPABASE_SERVICE_ROLE_KEY | All four; business server secret |
| AUTH_HANDOFF_SECRET | All four; existing shared auth secret, 32+ bytes |
| GREENPLUS_ACCOUNT_ORIGIN | Per-project actual HTTPS portal origin |
| NEXT_PUBLIC_WEB_*_URL | Actual hosted portal origins |
| GREENPLUS_CANONICAL_GATEWAY_URL | All four; secured HTTPS bridge + /gateway |
| GREENPLUS_CANONICAL_IDENTITY_KEY | All four; existing host identity secret |
| GREENPLUS_BRIDGE_TOKEN | All four; matching host bridge secret |
| GREENPLUS_BRIDGE_CF_ACCESS_CLIENT_ID / GREENPLUS_BRIDGE_CF_ACCESS_CLIENT_SECRET | If using Cloudflare Access, matching server service token |
| GREENPLUS_PROVISIONER_URL | Admin; secured bridge + /orchestrator/v1/provision |
| GREENPLUS_STORAGE_INTERNAL_URL / GREENPLUS_STORAGE_PUBLIC_ORIGIN | Hosted Docker storage via HTTPS bridge /storage |
| GREENPLUS_STORAGE_HTTP_KEY | Matching host storage secret |
| GREENPLUS_AI_SERVICE_URL / GREENPLUS_AI_SERVICE_KEY | Configured AI HTTPS endpoint and matching secret |

Retain other service-specific keys. Never expose private keys via NEXT_PUBLIC_.
For OAuth, payment, job and storage settings, the existing pilot restrictions
still apply; these settings do not certify the corresponding workflows.
No private URL, Postgres port, pgAdmin or Docker socket is exposed by this patch.

Redeploy all four projects at the same commit. Production and Preview can both
operate against the same dedicated registry if explicitly configured for the
same demo. Avoid running old fixed-mode deployments concurrently as they do not
participate in registry leases.

## Validate

1. GET /api/health in all four portals should be 200. GET /api/ready should be
   200 with provider supabase-online when the business DB is ready. In hosted
   routing the headers X-GreenPlus-Provider and X-GreenPlus-Routing-Version
   identify the request snapshot.
2. If /api/ready says Control plane unavailable, recheck routing URL, key,
   router digest and acquire/release RPC installation. If Provider transition in
   progress, Global Admin can resume only after lease drain/readiness checks.
   There is deliberately no automatic fallback when the registry is down.
3. Open Admin /control (not /login) and sign in with the global email/password account.
   Verify independent Supabase and Docker lists, metrics and audit.
4. Keep the local HTTPS bridge running and verify Docker readiness before
   pause -> lease count zero -> select Docker -> activate. Then reload the
   other portals, clear business sessions and sign in with accounts belonging
   to the selected provider. Global Admin remains independent.
5. Verify /api/ready and actual read results on each portal. With disposable fixtures, create/edit a product, update inventory, submit a COD order and update its delivery status. Verify persisted results in the selected provider, unchanged data in the other provider, denied wrong role/tenant access, and 409 on payment callbacks or unknown mutations.
6. Return to Online by pause/drain/activate; never delete leases manually
   while any possible requests remain. Routing changes do not migrate data.

## Limits / local mode / rollback

The runtime demo admits an explicit allowlist of existing business mutation route families in both providers. It retains authentication, membership, tenant checks, leases, compare-and-swap and target readiness. Online payment/cron/stream/signed-upload and known cross-request operations remain blocked; store CRUD and explicit provisioning retry use the existing Admin business routes and authenticated provisioner; other physical lifecycle operations remain under the existing operator flow. Do not switch provider while provisioning is running or after a timeout until the local job is confirmed finished. Use disposable fixtures only. Stop fixed-mode writers before lifecycle maintenance. Do not use this patch for real customer data or claim production compatibility.

Local npm launchers and Compose still use GREENPLUS_DOCKER from the root .env
(false Online, true Docker). Legacy local routing rehearsal remains optional
through GREENPLUS_CONTROL_PLANE_MODE=preview; remove that variable locally
when running fixed-mode business demos. Neither flag is required on Vercel.

Rollback: stop hosted demo traffic, drain leases, use the prior known-good
source revision in all four projects, restore that revision's fixed Online
environment (GREENPLUS_CONTROL_PLANE_MODE=fixed; GREENPLUS_DOCKER=false), and
redeploy it. Merely setting fixed on this patch will not turn off hosted
routing. Keep all data and control/audit records.

## Evidence

Offline unit/contract tests are recorded in the checkpoint and patch manifest.
A full Next build, actual hosted login, real control RPC/tenant reads and the
full cutover checks are not certified by the patch. The production release
gate remains NO GO.
