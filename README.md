# GreenPlus

A Full-Stack Smart E-Grocery Platform for Organic Produce, with three web applications: Web Admin, Web Client, and Web Shipper. Frontend built with Next.js, Tailwind CSS, Zustand, and TanStack Query. Current working backend: Supabase Online (PostgreSQL · custom GreenPlus sessions · Realtime · Storage). Docker Multi-tenant is the intended independent alternative; its canonical data plane is under staged verification. Supabase Local is development/testing only. DevOps via Docker, Nginx, and GitHub Actions · Monitoring via Sentry + BetterStack.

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

# Prepare/update Docker and local schema once, or after infrastructure changes.
npm run update
# Start existing Docker services and the ordered interactive workspace (no rebuild).
npm run dev
# Includes optional AI Docker, local pgAdmin, S3 storage and Catalog host worker.
# See DOCKER_AUTOMATION_GUIDE.md for setup and testing.

# Only web apps; no Docker reconciliation or database changes:
npm run web
# Read-only Supabase migration + Storage checks without starting Docker:
node scripts/ci/dev-supabase-compatibility.mjs
# Remote Supabase version status (requires linked project + Supabase CLI):
npm run supabase:migrations:status
# For optional HTTP route prewarming, use a second terminal: node scripts/prewarm-dev.mjs
# Or start individual apps
npm run web:client   # Port 3002
npm run web:admin    # Port 3000
npm run web:shipper  # Port 3001

# Check code quality
npm run lint        # ESLint
npm run typecheck   # TypeScript
npm run build       # Full production build
```

## Backend selection — 2026-12-10

Set `GREENPLUS_BACKEND` explicitly in root `.env.local` (do not combine with the old `GREENPLUS_DOCKER=true` except for `supabase-local`).

| Mode | Status | Command |
|---|---|---|
| `supabase-online` | Existing functional backend; no Docker dependency in explicit mode | `npm run dev` / `npm run web` |
| `docker-multitenant` | Canonical PG17 data plane staging; full portal cutover blocked | `npm run update` or `npm run docker -- canonical up` |
| `supabase-local` | Independent developer/testing environment | `npm run update`, `npm run dev` |

See [Docker Multi-tenant swap](docs/DOCKER_MULTITENANT_SWAP.md) for topology, fixed tenant scope bindings, test commands, compatibility gaps and release criteria. The new canonical gateway runs on `127.0.0.1:4200`; the PG16 demo gateway remains `4100` for legacy testing only. No automatic online data transfer or remote migration is performed. The upgraded checkout code requires migration `0026` before deploying the new app version to an existing online backend; the currently deployed online application is unchanged.

## Project Structure

```
GreenPlus/
├── web-client/          # Customer-facing app (dev Port 3002)
├── web-admin/           # Admin dashboard (dev Port 3000)
├── web-shipper/         # Shipper app (Port 3001)
├── packages/supabase-shared/ # Shared utilities
├── nginx/               # Gateway reverse proxy
├── .github/workflows/   # CI/CD pipelines
├── docker-compose.yml   # Local deployment
└── README.md
```

### Safe local development / compatibility

`npm run update` prepares and reconciles the local Docker environment: read-only Supabase compatibility audit, gateway/AI build, local SQL migrations and verification, catalog inventory, pgAdmin and private S3 initialization. It does not launch web processes or a host worker. Run it once on a new installation and after Docker/schema/config changes, with dev and the worker stopped. It does not pull Git, install npm dependencies or push Supabase Cloud migrations.

`npm run dev` starts already-created containers and waits for running/healthy state, verifies the authenticated local gateway configuration, then starts the ordered GreenPlus TUI (Admin, Shipper, Client, Docker, pgAdmin, Storage, optional AI). No build, pull, repeated migration or full audit. `npm run docker` is the same Docker fast start with a foreground worker; `npm run docker:up` starts existing services only, without a worker. If a service is missing, use `npm run update`; never silently bootstrap. Run `npm run docker:all` for explicit full tests. Supabase remote verification is read-only and may report NOT VERIFIED when CLI/link is unavailable. Full Supabase service parity is NOT CERTIFIED.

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

**Local development uses a single shared `GreenPlus/.env.local` for Web Admin,
Web Client, and Web Shipper.** Put machine-specific credentials and AI config there.
The root `.env` is an optional fallback and is also used by Docker Compose;
OS/Vercel/CI environment variables take precedence. Never add secrets with a
`NEXT_PUBLIC_` prefix. Do not keep `web-admin/.env.local`, `web-client/.env.local`,
or `web-shipper/.env.local`: Next.js would auto-load those workspace files.
Merge any useful existing keys into the root file and back up/remove workspace
files before starting any app. Keep `.env.local` out of Git (already ignored).

Example (replace placeholders locally and **never commit** this file):

```dotenv
GREENPLUS_AI_SERVICE_URL=http://127.0.0.1:8100
GREENPLUS_AI_SERVICE_KEY=REPLACE_WITH_RANDOM_32_BYTE_PLUS_SECRET
```

Restart `npm run web` after editing the shared file. Docker Compose and the
AI service may still require the appropriate keys supplied in root `.env` or
via host/container environment; this change affects Next.js app loading, not
Docker Compose's separate dotenv handling.

Create `.env` in project root (fallback and Docker configuration):

```bash
# Required
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=       # Admin app only — protected API routes
SUPABASE_PASS=                   # DB direct connection / migrations
AUTH_HANDOFF_SECRET=             # Shared server-side signing key for Admin, Client and Shipper (32+ bytes)
NEXT_PUBLIC_WEB_CLIENT_URL=http://localhost:3002
NEXT_PUBLIC_WEB_ADMIN_URL=http://localhost:3000
NEXT_PUBLIC_WEB_SHIPPER_URL=http://localhost:3001

# Optional
SENTRY_DSN_ADMIN=
SENTRY_DSN_CLIENT=
SENTRY_AUTH_TOKEN=               # Only needed in CI for sourcemap uploads
SENTRY_ORG=
NEXT_PUBLIC_SENTRY_ORG=
SENTRY_PROJECT_CLIENT=
NEXT_PUBLIC_SENTRY_PROJECT_CLIENT=
SENTRY_PROJECT_ADMIN=
NEXT_PUBLIC_SENTRY_PROJECT_ADMIN=

BETTER_STACK_SOURCE_TOKEN=
NEXT_PUBLIC_BETTER_STACK_SOURCE_TOKEN=
BETTER_STACK_URL=
NEXT_PUBLIC_BETTER_STACK_URL=
```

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
npm run update             # Prepare/update local infrastructure when necessary
npm run dev                # All apps + existing Docker services
npm run web:client         # web-client only
npm run web:admin          # web-admin only
npm run web:shipper        # web-shipper only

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

- Development: Admin `http://localhost:3000`, Client `http://localhost:3002`, Shipper `http://localhost:3001`, three-tier gateway `http://127.0.0.1:4100`.
- The **full** `docker-compose.yml` publishes Admin `3100`, Shipper `3101`, Client `3102` (internal ports remain `3000/3001/3002`). Host development retains `3000/3001/3002`. See [Docker layout](docs/DOCKER_LAYOUT.md).
- `npm run dev` starts existing local Docker database and support services, not the full production web Docker Compose stack, before launching the ordered GreenPlus TUI. Use `npm run update` to prepare them first.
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
`npm run check-all` and `npm run lint` inspect code without formatting or deleting source.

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
