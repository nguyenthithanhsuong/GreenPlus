# syntax=docker/dockerfile:1
# Next standalone runtime: no source tree or devDependencies in the published image.
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json turbo.json ./
COPY web-admin/package.json ./web-admin/package.json
COPY web-manager/package.json ./web-manager/package.json
COPY web-client/package.json ./web-client/package.json
COPY web-shipper/package.json ./web-shipper/package.json
COPY packages/supabase-shared/package.json ./packages/supabase-shared/package.json
COPY packages/tenant-routing/package.json ./packages/tenant-routing/package.json
RUN --mount=type=cache,target=/root/.npm npm ci --prefer-offline --no-audit --no-fund

FROM node:24-alpine AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_SENTRY_DSN_ADMIN
ARG SENTRY_DSN_ADMIN
ARG SENTRY_ORG
ARG SENTRY_PROJECT_ADMIN
ARG GITHUB_SHA
ARG NEXT_PUBLIC_GITHUB_SHA

ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY
ENV NEXT_PUBLIC_SENTRY_DSN_ADMIN=$NEXT_PUBLIC_SENTRY_DSN_ADMIN
ENV SENTRY_DSN_ADMIN=$SENTRY_DSN_ADMIN
ENV SENTRY_ORG=$SENTRY_ORG
ENV SENTRY_PROJECT=$SENTRY_PROJECT_ADMIN
ENV SENTRY_PROJECT_ADMIN=$SENTRY_PROJECT_ADMIN
ENV GITHUB_SHA=$GITHUB_SHA
ENV NEXT_PUBLIC_GITHUB_SHA=$NEXT_PUBLIC_GITHUB_SHA

ARG NEXT_PUBLIC_WEB_MANAGER_URL
ARG NEXT_PUBLIC_WEB_ADMIN_URL
ARG NEXT_PUBLIC_WEB_CLIENT_URL
ARG NEXT_PUBLIC_WEB_SHIPPER_URL
ENV NEXT_PUBLIC_WEB_MANAGER_URL=$NEXT_PUBLIC_WEB_MANAGER_URL
ENV NEXT_PUBLIC_WEB_ADMIN_URL=$NEXT_PUBLIC_WEB_ADMIN_URL
ENV NEXT_PUBLIC_WEB_CLIENT_URL=$NEXT_PUBLIC_WEB_CLIENT_URL
ENV NEXT_PUBLIC_WEB_SHIPPER_URL=$NEXT_PUBLIC_WEB_SHIPPER_URL
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# The dummy key is never baked into the runtime image.
RUN --mount=type=cache,id=gp-web-manager-next,target=/app/web-manager/.next/cache,sharing=locked SUPABASE_SERVICE_ROLE_KEY=ci-build-only-not-a-real-key npm run build -w web-manager \
    && test -f web-manager/.next/standalone/web-manager/server.js

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3001 \
    HOSTNAME=0.0.0.0
RUN addgroup -S greenplus && adduser -S greenplus -G greenplus
COPY --from=builder --chown=greenplus:greenplus /app/web-manager/.next/standalone ./
COPY --from=builder --chown=greenplus:greenplus /app/web-manager/.next/static ./web-manager/.next/static
COPY --from=builder --chown=greenplus:greenplus /app/web-manager/public ./web-manager/public
RUN mkdir -p /app/web-manager/.next && chown -R greenplus:greenplus /app/web-manager/.next
USER greenplus
WORKDIR /app/web-manager
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3001/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
