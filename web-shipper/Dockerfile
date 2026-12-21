# syntax=docker/dockerfile:1
# All commands operate from the npm workspace root.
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
ARG NEXT_PUBLIC_SENTRY_DSN_SHIPPER
ENV NEXT_PUBLIC_SENTRY_DSN_SHIPPER=$NEXT_PUBLIC_SENTRY_DSN_SHIPPER
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY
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
# Supabase service role and session secret are intentionally NOT Docker build args.
# They must only be supplied to the running container.
RUN --mount=type=cache,id=gp-web-shipper-next,target=/app/web-shipper/.next/cache,sharing=locked npm run build -w web-shipper \
    && test -f web-shipper/.next/standalone/web-shipper/server.js

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3002 \
    HOSTNAME=0.0.0.0

RUN addgroup -S greenplus && adduser -S greenplus -G greenplus
# outputFileTracingRoot is the monorepo root, so the standalone entry lives at
# /app/web-shipper/server.js and shared packages are traced as needed.
COPY --from=builder --chown=greenplus:greenplus /app/web-shipper/.next/standalone ./
COPY --from=builder --chown=greenplus:greenplus /app/web-shipper/.next/static ./web-shipper/.next/static
COPY --from=builder --chown=greenplus:greenplus /app/web-shipper/public ./web-shipper/public
RUN mkdir -p /app/web-shipper/.next && chown -R greenplus:greenplus /app/web-shipper/.next
USER greenplus
WORKDIR /app/web-shipper
EXPOSE 3002
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3002/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "server.js"]
