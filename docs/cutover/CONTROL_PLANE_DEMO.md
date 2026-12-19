# GreenPlus control-plane verification

Use approved staging accounts and disposable stores. Record the candidate, UTC timestamp, provider, deployment form and persisted readback in the [acceptance matrix](ACCEPTANCE_MATRIX.md).

## Demonstrated capabilities

- Host readiness was observed for all four named portals under both providers. Canonical public store listing returned four rows.
- The local Canonical demo Admin signed in on localhost after a foreign-origin request was denied, read the live session and selected provider, and signed out. An anonymous infrastructure request returned 401. The read-only host inventory was checked separately against Docker.
- The approved demo sequence below still needs authenticated Manager, Employee, Shipper and Client workflows, browser verification of the infrastructure panel, safe tenant lifecycle and rollback, both current container modes, hosted access and device results. Treat those steps as verification targets.

| Portal | Host dev | Docker published |
|---|---:|---:|
| Admin | 3000 | 3100 |
| Manager and Employee | 3001 | 3101 |
| Shipper | 3002 | 3102 |
| Client | 3003 | 3103 |

## Host workflows

Run one provider at a time with the existing dependencies and cache.

```powershell
$env:GREENPLUS_DOCKER = 'false'
npm.cmd run dev
```

From a second shell, verify both liveness and readiness for all four portals. Compare the returned service and provider with the selected environment.

```powershell
3000..3003 | ForEach-Object {
  Invoke-RestMethod "http://127.0.0.1:$_/api/health" -TimeoutSec 10
  Invoke-RestMethod "http://127.0.0.1:$_/api/ready" -TimeoutSec 10
}
```

Use `http://localhost` with the assigned port when signing in through the default dev launcher. Check Admin global and per-store views, Manager inventory and order workflows, Shipper assignment, and Customer checkout. Verify persisted rows under the expected provider. Confirm a revoked or wrong-role session cannot read the same resources.

To exercise the authorized local provider transition, finish in-flight fixture operations, stop the workspace with its own Ctrl+C, set `GREENPLUS_DOCKER=true`, and run `npm.cmd run dev` again. Repeat readiness and the same business checks with two Basic tenants and one tenant each in Pro and Enterprise. Use **Hệ thống → Hạ tầng Docker** for the service inventory and **Hệ thống → Nguồn dữ liệu** for the active provider. To roll back this local configuration exercise, end the workspace and use the original selector before restarting. Verify the previous provider, session boundaries and its expected records.

## Docker web workflows

```powershell
npm.cmd run docker:check:web -- --config-only
npm.cmd run docker:check:web
```

Set the selected provider before running the commands. The Canonical configuration joins the existing `greenplus-three-tier_canonical-edge` network. Configure the gateway, identity, storage and auth credentials through server-only variables. The Canonical Admin container needs an authorized HTTPS `GREENPLUS_PROVISIONER_URL` for Pro and Enterprise provisioning and host inventory. Use the bridge token where the authorized endpoint requires it. Keep the browser storage URL distinct from the Docker service hostname.

If a portal is running an older image, record the mismatch. Rebuild and update the affected portal only when its deployment window is authorized. Repeat authenticated read, mutation, outage and isolation checks after updating. Capture these results under Containers Online or Containers Canonical.

## Database and release verification

```powershell
npm.cmd run supabase:migrations:check
node tests/e2e/cutover-postgres-fixture.mjs
npm.cmd run cutover:check -- --json
```

The PostgreSQL fixture uses a disposable PG17 container with networking disabled. Verify backup restores against a separate approved target before any tenant migration. Retain the prior configuration and tested restore artifact for rollback. D3 and D4 require the four real authorized HTTPS portals and the relevant persisted effects, including a D4 request correlated with the expected local tenant. Run the device flows in the [mobile runbook](../../mobile/README.md) and the provider flows in the [payment sandbox guide](PAYMENT_SANDBOX_SETUP.md).
