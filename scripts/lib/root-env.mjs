// Local application dotenv policy. Generated Docker database credentials remain
// in their managed file and are deliberately NOT merged into application env.
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';

export const PROJECT_ROOT = resolve(import.meta.dirname, '../..');
export const WEB_APPS = Object.freeze(['web-admin','web-manager','web-client','web-shipper']);
export const SECRET_ALIASES = Object.freeze({
  NEXT_PUBLIC_SENTRY_AUTH_TOKEN: 'SENTRY_AUTH_TOKEN',
  NEXT_PUBLIC_BETTER_STACK_SOURCE_TOKEN: 'BETTER_STACK_SOURCE_TOKEN',
});
const MODE_FILES = ['.env.development','.env.development.local','.env.production','.env.production.local','.env.test','.env.test.local'];
export const LEGACY_ENV_PATHS = Object.freeze([
  '.env.local', ...MODE_FILES,
  ...WEB_APPS.flatMap(app => ['.env','.env.local',...MODE_FILES].map(file => app+'/'+file)),
]);
export function assertSingleRootEnv(root=PROJECT_ROOT, env=process.env) {
  const legacy=LEGACY_ENV_PATHS.filter(file=>existsSync(resolve(root,file)));
  if(legacy.length)throw Error('Legacy env files found: '+legacy.join(', ')+'. Stop the apps; run node scripts/unify-web-env.mjs then --apply.');
  const file=resolve(root,'.env');
  if(existsSync(file)&&!lstatSync(file).isFile())throw Error('Root .env must be a regular file.');
  // Check names only; never echo a token.
  const values=existsSync(file)?parseEnv(readFileSync(file,'utf8')):{};
  const unsafe=Object.keys(SECRET_ALIASES).filter(k=>Object.hasOwn(values,k)||Object.hasOwn(env,k));
  if(unsafe.length)throw Error('Public secret aliases prohibited: '+unsafe.join(', ')+'. Migrate .env and remove aliases from OS/CI/Vercel environment.');
  return values;
}
export function readRootEnv(root=PROJECT_ROOT, env=process.env) {
  return {...assertSingleRootEnv(root,env),...env};
}
