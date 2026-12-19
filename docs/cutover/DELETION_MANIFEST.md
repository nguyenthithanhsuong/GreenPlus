# GreenPlus source deletion manifest

Baseline Git HEAD `6f7c009`.

There are currently zero tracked source deletions in this execution. The Catalog lab remains on the explicit Online-only lab route for backward-compatible tooling. Manager wrappers remain pending business module migration and replacement verification.

Staff middleware and route policy now live in `packages/staff-core`. The original Admin middleware file remains its App Router entry and the original Admin policy path remains a compatibility export. Manager middleware imports the neutral implementation directly.

| Path | Baseline blob hash | Reason | Replacement | Dependency proof and verification | Rollback |
|---|---|---|---|---|---|

## Candidates awaiting dependency verification

| Candidate | Known dependency or entry point | Planned replacement or decision |
|---|---|---|
| `web-admin/src/lib/portal-access.ts` | Admin UI aliases and existing route-policy tests import this compatibility export. | Point consumers to `packages/staff-core/portal-access.mjs`, then verify Admin and Manager builds and route policy before removal. |
| Manager wrappers under `web-manager/src/app` and `scripts/sync-manager-routes.mjs` | The generator and CI currently verify 101 Manager entries that import Admin implementations. | Move shared business services/UI to neutral modules and own route assembly in each portal. Verify direct URLs, builds and both providers before removing wrappers or the generator. |
| `web-admin/backend/core/docker-gateway.mjs`, `/api/tenant-demo` and lab UI | The explicit Catalog lab, commerce inspectors, gateway tests and legacy tooling still use port 4100. | Keep isolated until the owner can retire the lab or confirms which workflows require migration to Canonical. |
| `web-admin/src/app/backend`, `web-admin/frontend/backend/SupabaseCrudExplorer`, `web-admin/src/lib/supabaseExamples` | Debug or example code may still have App Router, UI and test consumers. Exact dependencies remain to be verified. | Audit generated routes and references, then isolate or retire after production route and debug-security verification. |
| Category, review, complaint, inventory/state and price services plus `crudPresets.ts` and `databaseRelationships.ts` | Audit candidates in [CP acceptance](ADMIN_CONTROL_PLANE_ACCEPTANCE.md). Direct, dynamic and build consumers remain to be verified. | Keep or consolidate after consumers and both portal builds are verified. Record exact path, baseline hash and rollback before any deletion. |
