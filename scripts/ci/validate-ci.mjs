import { readFileSync,existsSync } from 'node:fs';
import { resolve } from 'node:path';
const root=resolve(import.meta.dirname,'../..');
const read=p=>readFileSync(resolve(root,p),'utf8');
const requiredFiles=[
  'scripts/ci/check-external.mjs','scripts/ci/ci-report.mjs','scripts/ci/github-actions-report.mjs','scripts/ci/check-vercel-deployments.mjs','scripts/ci/smoke-images.sh','tests/ci-pipeline.test.mjs',
  'scripts/test-three-tier-transactions.mjs','scripts/test-three-tier-lifecycle.mjs',
  'scripts/repair-three-tier-commerce.mjs','scripts/three-tier-docker.mjs',
  'docker/three-tier/sql/shared/003_inventory_orders.sql',
  'docker/three-tier/sql/shared/004_payment_delivery_simulation.sql',
  'docker/three-tier/sql/enterprise-a/003_inventory_orders.sql',
  'docker/three-tier/sql/enterprise-a/004_payment_delivery_simulation.sql',
  'docker/three-tier/sql/enterprise-b/003_inventory_orders.sql',
  'docker/three-tier/sql/enterprise-b/004_payment_delivery_simulation.sql',
  'supabase/tests/database/001_rls.test.sql',
];
for(const file of requiredFiles){if(!existsSync(resolve(root,file)))throw Error(`Required CI file missing: ${file}. Commit earlier Phase patches too.`);}
const ci=read('.github/workflows/ci.yml');
const checks=['pipeline-contracts:','frontend-ci:','backend-ci:','ai-service-ci:','docker-db-ci:','supabase-db-ci:','external-services-ci:','docker-build:','ci-report:'];
for(const check of checks)if(!ci.includes(check))throw Error(`Missing CI gate ${check}`);
for(const job of checks.slice(0,-2))if(!ci.includes(job.replace(/:$/,'')))throw Error(`Docker build depends on missing job: ${job}`);
if(!ci.includes('needs: [pipeline-contracts, frontend-ci, backend-ci, ai-service-ci, docker-db-ci, supabase-db-ci, external-services-ci]'))throw Error('Docker build needs all seven gates');
if(!ci.includes("github.ref == 'refs/heads/main'"))throw Error('Image publication must be main-only');
if(!ci.includes('secrets.NEXT_PUBLIC_SUPABASE_URL'))throw Error('Main image needs real public Supabase URL, not the CI placeholder');
if(ci.includes('continue-on-error: true'))throw Error('Do not downgrade required gates to nonblocking');
if(!ci.includes('node scripts/ci/dependency-version-gate.mjs'))throw Error('Missing offline patched-Next gate');
if(!ci.includes('node scripts/ci/dependency-audit.mjs'))throw Error('Missing high/critical runtime audit');
if(!ci.includes('run: node scripts/ci/check-docker-tenants.mjs --advisory'))throw Error('Remote gateway must treat downtime as advisory without silencing tenant leaks');
if(!ci.includes('run: node scripts/ci/check-external.mjs --output'))throw Error('Missing advisory provider diagnostics');
if(!ci.includes('if: always()\n    needs: [pipeline-contracts'))throw Error('CI report must run even when a required gate fails');
if(!existsSync(resolve(root,'.github/workflows/ci-cd-reports.yml')))throw Error('Missing dedicated Actions CI/CD Reports dashboard');
for(const app of ['web-admin','web-manager','web-client','web-shipper']){
 const df=read(`${app}/Dockerfile`);
 for(const secret of ['SUPABASE_SERVICE_ROLE_KEY','SENTRY_AUTH_TOKEN','BETTER_STACK_SOURCE_TOKEN']){
  const forbidden=new RegExp(`^(?:ARG|ENV)\\s+${secret}(?:\\s|=)`, 'm');
  if(forbidden.test(df))throw Error(`${app} Dockerfile embeds ${secret} via build args or ENV`);
 }
}
for(const name of ['deploy-prod.yml','deploy-staging.yml']){
 const y=read(`.github/workflows/${name}`);
 if(/on:\s*\n\s*push:/m.test(y))throw Error(`Unsafe independent deploy trigger in ${name}`);
 if(/Deploying to (?:production|staging)\.\.\./.test(y))throw Error(`Fake deployment success in ${name}`);
}
console.log('PASS: seven core gates, advisory provider reporting, CI/CD dashboard, secret-free Dockerfiles and guarded deployment.');
