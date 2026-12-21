# GreenPlus

A Full-Stack Smart E-Grocery Platform for Organic Produce, with four web applications: Web Admin, Web Manager, Web Shipper, and Web Client. Frontend built with Next.js, Tailwind CSS, Zustand, and TanStack Query. Current working backend: Supabase Online (PostgreSQL · custom GreenPlus sessions · Realtime · Storage). Docker Multi-tenant is the intended independent alternative; its canonical data plane is under staged verification. Supabase Local is development/testing only. DevOps via Docker, Nginx, and GitHub Actions · Monitoring via Sentry + BetterStack.

[![CI](https://github.com/nguyenthithanhsuong/GreenPlus/actions/workflows/ci.yml/badge.svg)](https://github.com/nguyenthithanhsuong/GreenPlus/actions/workflows/ci.yml)

[![Deploy to Staging](https://github.com/nguyenthithanhsuong/GreenPlus/actions/workflows/deploy-staging.yml/badge.svg)](https://github.com/nguyenthithanhsuong/GreenPlus/actions/workflows/deploy-staging.yml)

[![Deploy to Production](https://github.com/nguyenthithanhsuong/GreenPlus/actions/workflows/deploy-prod.yml/badge.svg)](https://github.com/nguyenthithanhsuong/GreenPlus/actions/workflows/deploy-prod.yml)

## Technology Stack

| Layer                | Technology                           |
| -------------------- | ------------------------------------ |
| **Framework**        | Next.js 16, React 19, TypeScript     |
| **Styling**          | Tailwind CSS                         |
| **State**            | Zustand, TanStack Query v5           |
| **API**              | Next.js App Router, REST             |
| **Authentication**   | GreenPlus gpc1 sessions, RBAC, MFA   |
| **Database**         | Supabase PostgreSQL + RLS            |
| **Realtime**         | Supabase Realtime (postgres_changes) |
| **Storage**          | Supabase Storage (signed uploads)    |
| **Gateway**          | Nginx portal-specific virtual hosts |
| **Containerization** | Docker, Docker Compose               |
| **Monorepo**         | Turborepo                            |
| **CI/CD**            | GitHub Actions                       |
| **Error Tracking**   | Sentry                               |
| **Observability**    | Sentry, Better Stack, GitHub Actions |

###

npx supabase migration new <ten_thay_doi> # tạo file SQL rỗng, bạn viết SQL vào
npx supabase db reset # test lại trên local
npx supabase db push --dry-run # xem sẽ áp dụng gì lên cloud
npx supabase db push # áp dụng thật
npx supabase migration list # đối chiếu local và remote

### Local Development

```bash
# Install dependencies
npm install

# Prepare/update the three-tier Docker data services once, or after infrastructure changes.
npm run docker:tier
# Start existing Docker services, AI and all web portals (no rebuild).
# The portals use Supabase Online; Supabase Local is not started.
npm run dev
# Includes AI Docker, the three-tier data gateway and Catalog host worker.
# See DOCKER_AUTOMATION_GUIDE.md for setup and testing.

# Web apps only against Supabase Online; no Docker services:
npm run web
# Read-only Supabase migration + Storage checks without starting Docker:
node scripts/ci/dev-supabase-compatibility.mjs
# Remote Supabase version status (requires linked project + Supabase CLI):
npm run supabase:migrations:status
# For optional HTTP route prewarming, use a second terminal: node scripts/prewarm-dev.mjs
# Or start individual apps
npm run admin    # Platform Admin, port 3000
npm run manager  # Manager / Employee, port 3001
npm run shipper  # Shipper, port 3002
npm run client   # Client, port 3003

# Check code quality
npm run lint        # ESLint
npm run typecheck   # TypeScript
npm run build       # Full production build
```

## Backend selection — local fixed mode and hosted seminar demo

For Vercel demo deployments (including main), all four portals now use the dedicated Control Plane registry with the existing read-routing restrictions. No user-defined hosted mode selector is required. See [hosted demo setup and rollback](control-plane/HOSTED_DEMO.md). This is not full production cutover; use isolated disposable data. The fixed-mode settings below still apply to local launchers and containers.

`GREENPLUS_DOCKER` is the local fixed-mode application backend selector: `false` (also the default when unset) selects Supabase Online, and `true` selects Docker Full Multi-tenancy. The legacy `GREENPLUS_BACKEND` variable is rejected as a mode selector. Docker Full Multi-tenancy remains fail-closed until application parity and runtime gates pass; no startup command silently switches it to Supabase. Supabase Local remains a legacy developer utility, not an application backend.

| Mode | Status | Command |
|---|---|---|
| `GREENPLUS_DOCKER=false` | Existing functional Supabase Online application backend; Docker 3-tier demo is optional | `npm run dev` / `npm run web` |
| `GREENPLUS_DOCKER=true` | Canonical PG17 data plane staged; full portal cutover blocked with an explicit startup error | `npm run update` or `npm run docker -- canonical up` |

The canonical gateway runs on `127.0.0.1:4200`; the PG16 demo gateway remains `4100` for legacy testing only. No automatic online data transfer or remote migration is performed. The upgraded checkout code requires migration `0026` before deploying the new app version to an existing online backend; the currently deployed online application is unchanged.

## Project Structure

```
GreenPlus/
├── web-admin/           # Platform Admin (dev 3000)
├── web-manager/         # Manager / Employee (dev 3001)
├── web-shipper/         # Shipper (dev 3002)
├── web-client/          # Client (dev 3003)
├── packages/supabase-shared/ # Shared utilities
├── nginx/               # Gateway reverse proxy
├── .github/workflows/   # CI/CD pipelines
├── docker-compose.yml   # Local deployment
└── README.md
```

### Safe local development / compatibility

`npm run docker:tier` prepares the legacy three-tier demo services. With `GREENPLUS_DOCKER=false`, `npm run dev` starts existing demo services, AI, the host worker and all four portals against Supabase Online; it does not build, pull or migrate the demo stack. The tabbed terminal has separate read-only **Test Docker DB** and **Test Supabase Online** checks. The Docker check targets the selected backend's database stack, while the Online check explicitly probes the HTTPS Supabase endpoint even when Docker is selected. Use Left/Right or Tab to switch, 1–0 to select, Enter to run a check, and `R` to rerun a check or restart a workspace-owned service. Existing portal servers are reported as external and are not stopped.

With `GREENPLUS_DOCKER=true`, `npm run update` prepares the canonical PG17 data plane, identity control plane, storage gateway and configured AI service; it does not start the web portals or transfer Supabase data. `npm run dev` deliberately blocks portal startup until identity/session, business-route, realtime, tenant-fixture, storage portability, rollback and four-portal E2E gates are certified. Neither workflow pushes Supabase Cloud migrations or silently switches backends. `npm run dev:workspace` retains the separate legacy workspace workflow.

### Docker Deployment

```bash
# Start all services with unified gateway
docker compose up -d

# Gateway runs on port 8080
curl http://localhost:8080/health
curl http://localhost:8080/api/health
curl http://localhost:8080/admin
```

## Environment Variables

All four web portals, local launchers and the AI Compose workflow share one
application dotenv file: **GreenPlus/.env**. Existing OS/CI/Vercel variables take
precedence. Do not create root .env.local or portal-level dotenv files.
Existing installations must stop their portals and migrate once:

    npm run env:check
    npm run env:merge
    npm run env:check

The migration does not print values, refuses conflicting assignments or mode-specific
config, archives original files as ignored .greenplus-migrated.bak files, and
moves unsafe public telemetry-token aliases to their private counterparts.
Never overwrite your existing .env with a template. See
[environment audit and setup](docs/ENV_CONFIGURATION.md) and .env.example.

The managed docker/three-tier/.env contains independent database/internal
gateway credentials generated by the Docker bootstrap. Do not delete or merge it
into application env; it must stay consistent with existing database volumes.
Vercel and CI inject their own per-environment variables without needing any
local file. Never put secrets in NEXT_PUBLIC_*.

Restart all portals after changes. Rebuild only when required (public env values
are compiled into Next.js bundles). If AI container credentials changed, run the
authorized local AI update workflow, not volume resets.

## API Gateway Routes

The unified Nginx gateway on port 8080 provides:

```
GET  /health                 → Nginx health check
GET  /api/*                  → web-admin REST APIs
GET  /admin/*                → web-admin frontend (path-based)
GET  /*                      → web-client frontend (default)
```

## CI/CD Pipelines

Three GitHub Actions workflows:

| Workflow             | Trigger                   | What It Does                               |
| -------------------- | ------------------------- | ------------------------------------------ |
| `ci.yml`             | Push and PRs             | 3-app frontend matrix + backend + Docker/Supabase DB + external checks → guarded GHCR publish |
| `deploy-staging.yml` | Manual verification      | Verify SHA-pinned staging images (does **not** deploy) |
| `deploy-prod.yml`    | Successful `main` CI     | Verify SHA-pinned GHCR + Vercel production + PWA (does **not** deploy) |

Configure GitHub Secrets: Settings → Secrets → Add repository secrets

## Monitoring & Observability

### Health Checks

```bash
# Gateway health (Nginx)
curl http://localhost:8080/health

# Service health endpoints
curl http://localhost:8080/health           # Nginx
curl http://localhost:8080/api/health       # web-client
curl http://localhost:8080/admin/api/health # web-admin
```

### Logging (Better Stack)

- Automatic request logging via middleware
- Custom application logging via `logger` utility
- Uptime monitoring with alerts

### Error Tracking (Sentry)

- Client-side error captures
- Server-side exception tracking
- Sourcemap uploads in CI/CD
- Optional but recommended

## Build Output

### web-client

- 22 routes (frontend + APIs)
- Supabase Auth integration
- React Query data fetching
- Zustand state management

### web-admin

- 12 routes (frontend + APIs)
- Service-role protected APIs
- Realtime subscriptions
- Signed file uploads

## Common Commands

```bash
# Development
npm run docker:tier        # Prepare/update the three-tier Docker data services
npm run dev                # All apps using Supabase Online + existing three-tier Docker data services
npm run client         # web-client only
npm run admin          # web-admin only
npm run shipper        # web-shipper only

# Validation
npm run lint               # ESLint all packages
npm run typecheck          # TypeScript check all packages
npm run build              # Production build

# Docker
docker-compose build       # Build images
docker compose up -d       # Start services
docker-compose logs -f     # View logs
docker-compose down        # Stop services
```

### Build or update local Docker stacks

Supabase Local still has a legacy preparation command, but is not selectable as an application backend or a viewer for GreenPlus Three Tier yet. `npm run docker:tier` prepares the demo data plane; the canonical Docker data plane is prepared separately. Full Docker-mode portal startup remains blocked until provider parity is implemented and verified:

```powershell
npm run docker:tier
npm run docker -- canonical up
npm run docker -- canonical plan
```

Do not use `npm run docker:web` as Docker Full Multi-tenancy; it is a legacy Supabase-backed web stack, not a certified canonical portal cutover.
## Deployment

### Local / Development

```bash
npm run dev
```

### Staging (Docker)

```bash
docker-compose build
docker compose up -d

# Or push to develop branch to trigger GitHub Actions
git push origin develop
```

### Production

```bash
# Push to main branch to trigger GitHub Actions
git push origin main

# Or manually deploy:
docker-compose pull
docker compose up -d
```

## Performance

- TypeScript compilation: ~16s
- Full build: ~1m 20s
- Docker image size: ~800MB (multi-stage)
- Health check response: <100ms
- API endpoint response: <500ms (typical)

## Security

✅ **Authentication**: Supabase Auth with JWT tokens
✅ **Authorization**: PostgreSQL RLS policies per role
✅ **Storage**: Signed uploads (server-side tokens)
✅ **Gateway**: Reverse proxy isolation
✅ **Secrets**: Service role key never fallback (enforced at runtime)
✅ **CI/CD**: GitHub encrypted secrets
✅ **Monitoring**: Better Stack with alert policies

## Troubleshooting

### Apps not starting

```bash
npm install
npm run build
docker-compose build
```

### Gateway routing issues

```bash
docker-compose logs nginx
curl docker-compose.exec nginx curl http://web-client:3000/health
```

### TypeScript errors

```bash
npm run typecheck
# Fix errors or
npm run typecheck -- --pretty
```

### Docker build fails

```bash
docker system prune
docker-compose build --no-cache
```

## Contributing

1. Create feature branch: `git checkout -b feature/my-feature`
2. Make changes and validate: `npm run lint && npm run typecheck && npm run build`
3. Push branch: `git push origin feature/my-feature`
4. GitHub Actions CI will run automatically
5. Create Pull Request
6. After approval, merge to develop (staging) or main (production)

### Deployment notes (November 2026)

- Development: Admin `http://localhost:3000`, Manager/Employee `http://localhost:3001`, Shipper `http://localhost:3002`, Client `http://localhost:3003`, three-tier gateway `http://127.0.0.1:4100`.
- The **full** `docker-compose.yml` publishes Admin `3100`, Manager/Employee `3101`, Shipper `3102`, Client `3103` (internal ports `3000/3001/3002/3003`). Host development uses `3000/3001/3002/3003`. See [Docker layout](docs/DOCKER_LAYOUT.md).
- `npm run dev` starts existing three-tier Docker data services and AI, then launches Admin, Shipper and Client against Supabase Online. It does not start Supabase Local or the production web Docker Compose stack. Use `npm run docker:tier` to prepare Docker services first.
- To deploy to Vercel, configure three projects with Root Directories `web-admin`, `web-client`, and `web-shipper`. Configure their respective environment variables without exposing service-role/session secrets as `NEXT_PUBLIC_*`.
- Client and Shipper are installable PWAs; Android TWA setup requires deployed HTTPS origins and signing certificate fingerprints. See `docs/VERCEL_MOBILE_RELEASE.md`.
- Existing Flutter app skeletons in `mobile/customer_app` and `mobile/shipper_app` are **not** compiled production apps and must not be confused with the PWA/TWA path.

#### Mobile release verification (PWA/TWA is the chosen implementation)

```powershell
npm run test
# Replace each URL with the actual deployed production HTTPS origin
npm run mobile -- client preflight https://YOUR-CLIENT-DOMAIN/
npm run mobile -- shipper preflight https://YOUR-SHIPPER-DOMAIN/
# Only after Bubblewrap initialization + signing + public SHA256 configuration:
npm run mobile -- client check https://YOUR-CLIENT-DOMAIN/
npm run mobile -- shipper check https://YOUR-SHIPPER-DOMAIN/
```

The PWA includes a safe offline shell and user-controlled worker updates. Shipper supports camera/QR-photo decoding and manual order lookup. **Only actual device testing** can confirm WebAPK installability, Android TWA Digital Asset Links, camera/GPS permissions and login. The current Docker data-source switch affects supported Admin sandbox routes, **not** the production Client/Shipper data stores. See `mobile/README.md` for current PWA/TWA instructions and acceptance limitations.

- CI publishes GHCR images **after** all mandatory gates; it does not automatically deploy Coolify. `Production Verify` only verifies deployed images/Vercel state and should not be interpreted as a deployment action.


### Repository maintenance / legacy cleanup (Nov 2026)

Use `npm run audit:unused` for a read-only whole-repository report (`artifacts/audits/unused-files.json`). It marks only review candidates: dynamic references and Next.js routes cannot be proven unused statically. The older checksum-allowlisted maintenance audit is still available as `node scripts/repo-maintenance.mjs scan` (read-only).
If you deliberately need the legacy quarantine workflow, use `node scripts/repo-maintenance.mjs clean` to preview, or `node scripts/repo-maintenance.mjs all --apply --zip` after backups; restore via `node scripts/repo-maintenance.mjs restore`. This is optional, NOT part of `npm run audit:unused`.
To archive obsolete Flutter prototypes as well, add `--legacy-flutter`. The scanner never deletes source and the legacy quarantine requires manual opt-in.
`npm run check` and `npm run lint` inspect code without formatting or deleting source.

See [the Docker three-tier command reference](docker/three-tier/README.md) for Docker/PWA subcommands and maintenance recovery.


## AI Assist rollout

For the isolated FastAPI AI service, five-role assistants, manager-governed promotions and Docker sandbox preview, see [the AI service guide](services/ai-assist/README.md). Apply migrations only after verifying existing Supabase migration history.

### Kho tri thức AI — review & bulk operations

Xem `GREENPLUS_AI_KNOWLEDGE_BULK_PATCH_GUIDE_20261117.md` để biết cách dùng FAQ có `audience`, migration `0020`, duyệt/từ chối/xóa mềm theo lô và yêu cầu đồng bộ Supabase/Docker trước khi triển khai.

### Canonical Docker swap continuation (staging, not production cutover)

Supabase Online remains the existing functional backend; Supabase Local is optional development/testing. Docker canonical uses separate PG17 tenant data and a `gp_control` identity schema. See [Docker multi-tenant swap](docs/DOCKER_MULTITENANT_SWAP.md) for dynamic tenant provisioning/resume, identity gateway, scoped business pilot, SeaweedFS (8340), transactional events, snapshots/restore drills and runtime gate commands. Full application startup for `docker-multitenant` is intentionally blocked until all application routing, live tests and data portability gates pass.

### Docker Multi-tenant swap — next integration

Docker is the intended independent replacement for functional Supabase Online; Supabase Local is for development/testing only. The latest canonical work connects identity repositories, selected existing portal APIs and Admin SSE, and adds explicit read-only Online database export and non-overwriting public media copy. See [Docker Multi-tenant Swap](docs/DOCKER_MULTITENANT_SWAP.md#next-integration-round--existing-portal-apis-admin-sse-online-export-2026-12-10) for `canonical source plan` and `canonical media plan`, security requirements and remaining gates. **Full swap is still blocked.** Never run export with production credentials unless authorized and using a protected local disk.

### Docker Multi-tenant — catalog integration and source rehearsal

The existing Admin Product/Category API now has a session-scoped canonical branch for list/create/update and Product status changes. Docker DELETE remains blocked; full portal startup remains blocked until parity. Run `npm run docker -- canonical rehearsal plan` to inspect the isolated 54-table source snapshot restore verification; see `docs/DOCKER_MULTITENANT_SWAP.md`. No remote data or live tenant data is modified by a rehearsal. The source-derived SRS package is delivered separately with method/file inventory and acceptance matrix.
