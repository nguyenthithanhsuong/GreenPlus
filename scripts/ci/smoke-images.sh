#!/usr/bin/env bash
set -euo pipefail
# Each Docker image is tested with fake credentials; never hit a real account.
cleanup() {
  for app in admin manager shipper client; do docker rm -f "greenplus-${app}-ci" >/dev/null 2>&1 || true; done
}
trap cleanup EXIT
for app in admin manager shipper client; do
  case "$app" in admin) inner=3000; outer=13000;; manager) inner=3001; outer=13001;; shipper) inner=3002; outer=13002;; client) inner=3003; outer=13003;; esac
  if docker image inspect --format '{{json .Config.Env}}' "greenplus/web-${app}:ci" \
      | grep -Eq 'SUPABASE_SERVICE_ROLE_KEY=|SENTRY_AUTH_TOKEN=|BETTER_STACK_SOURCE_TOKEN='; then
    echo "ERROR: ${app} image embeds a server-only credential variable; refusing to publish" >&2
    exit 1
  fi
  docker run -d --name "greenplus-${app}-ci" -p "127.0.0.1:${outer}:${inner}" \
    -e NEXT_PUBLIC_SUPABASE_URL=https://ci-placeholder.supabase.co \
    -e NEXT_PUBLIC_SUPABASE_ANON_KEY=ci-placeholder-anon-key \
    -e SUPABASE_SERVICE_ROLE_KEY=ci-placeholder-only \
    -e AUTH_HANDOFF_SECRET=ci-only-shared-session-secret-longer-than-32-bytes \
    "greenplus/web-${app}:ci" >/dev/null
  ready=0
  for attempt in $(seq 1 60); do
    status="$(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' "http://127.0.0.1:${outer}/" 2>/dev/null || true)"
    if [[ "$status" =~ ^(200|301|302|303|307|308)$ ]]; then ready=1; break; fi
    sleep 2
  done
  if [[ $ready -ne 1 ]]; then
    echo "ERROR: ${app} failed HTTP smoke. Last HTTP: ${status}" >&2
    docker logs --tail=100 "greenplus-${app}-ci" >&2 || true
    exit 1
  fi
  echo "PASS web-${app} HTTP root status ${status}"
  # Keep all three disposable containers alive; the unified, read-only smoke
  # runner checks the actual network boundaries (including /api/auth/me and
  # /api/shipper/deliveries) and emits a machine-readable report.

done

node scripts/testing/system-smoke.mjs \
  --admin http://127.0.0.1:13000 \
  --manager http://127.0.0.1:13001 \
  --client http://127.0.0.1:13003 \
  --shipper http://127.0.0.1:13002 \
  --report artifacts/ci/docker-system-smoke.json
