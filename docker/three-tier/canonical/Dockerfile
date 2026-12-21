FROM node:22-alpine
WORKDIR /app
COPY docker/three-tier/canonical/gateway.mjs docker/three-tier/canonical/catalog-pressure.mjs ./docker/three-tier/canonical/
COPY docker/three-tier/canonical/contract.mjs docker/three-tier/canonical/realtime.mjs docker/three-tier/canonical/identity.mjs docker/three-tier/canonical/business.mjs docker/three-tier/canonical/portal.mjs ./docker/three-tier/canonical/
COPY packages/tenant-routing/index.mjs packages/tenant-routing/tenant-schema.mjs packages/tenant-routing/postgrest-adapter.mjs ./packages/tenant-routing/
COPY packages/location/shipping-fee.mjs packages/location/road-routing.mjs packages/location/routed-checkout.mjs packages/location/delivery-fix.mjs ./packages/location/
COPY packages/payment-gateways/ ./packages/payment-gateways/
COPY packages/supabase-shared/src/backend-provider.mjs packages/supabase-shared/src/provider-context.mjs ./packages/supabase-shared/src/
USER node
EXPOSE 4200
CMD ["node", "docker/three-tier/canonical/gateway.mjs"]
