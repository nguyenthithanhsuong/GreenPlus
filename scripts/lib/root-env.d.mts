export const PROJECT_ROOT: string;
export const WEB_APPS: readonly string[];
export const SECRET_ALIASES: Readonly<Record<string, string>>;
export const LEGACY_ENV_PATHS: readonly string[];
export function assertSingleRootEnv(root?: string, env?: NodeJS.ProcessEnv): Record<string, string>;
export function readRootEnv(root?: string, env?: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
