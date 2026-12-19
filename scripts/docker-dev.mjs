
 // Start the selected application backend and all requested GreenPlus portals.
import { spawn } from 'node:child_process';
import {
  aiComposeEnvironment,
  aiConfigured,
  localServiceEnv,
} from './docker-ops.mjs';

import {
  buildAiServiceSpec,
  buildCanonicalServiceSpecs,
  checkDockerDaemon,
  defaultCheckTcp,
  defaultRunDocker,
  resumeActiveDynamicTenants,
  resumeServicePlan,
} from './docker-inspect.mjs';

import {
  inspectDependencyCache,
  inspectNextCaches,
} from './dev-cache.mjs';

import { runWorkspace } from './dev-workspace.mjs';

import {
  assertApplicationBackend,
  selectBackend,
} from '../packages/supabase-shared/src/backend-provider.mjs';

import { rootEnv } from './local-core.mjs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  readFileSync,
  mkdirSync,
  appendFileSync,
  writeFileSync,
} from 'node:fs';

import { format } from 'node:util';

import {
  ensureCanonicalSecrets,
} from './three-tier-canonical.mjs';

import {
  ensureIdentitySecrets,
} from './three-tier-canonical-identity.mjs';

import { createProvisionServer } from './canonical-provision-service.mjs';

const root = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '..'
);

// ============================================================
// LOGGING
// ============================================================

const logDir = resolve(root, 'logs', 'dev');

const timestamp = new Date()
  .toISOString()
  .replace(/[:.]/g, '-');

const sessionId = `${timestamp}-${process.pid}`;

const logFile = resolve(
  logDir,
  `greenplus-dev-${sessionId}.log`
);

const errorLogFile = resolve(
  logDir,
  `greenplus-errors-${sessionId}.log`
);

const latestLogFile = resolve(
  logDir,
  'latest.log'
);

const latestErrorLogFile = resolve(
  logDir,
  'latest-errors.log'
);

const originalConsole = {
  log: console.log.bind(console),
  info: console.info.bind(console),
  warn: console.warn.bind(console),
  error: console.error.bind(console),
  debug: console.debug.bind(console),
};

const sensitiveValues = new Set();

let loggingEnabled = false;

function registerSecrets(env = {}) {
  for (const [key, value] of Object.entries(env)) {
    if (
      /KEY|SECRET|PASSWORD|TOKEN|CREDENTIAL|DATABASE_URL/i.test(key) &&
      typeof value === 'string' &&
      value.length >= 8
    ) {
      sensitiveValues.add(value);
    }
  }
}

function redactSecrets(value) {
  let message = String(value);

  const secrets = [...sensitiveValues].sort(
    (a, b) => b.length - a.length
  );

  for (const secret of secrets) {
    message = message
      .split(secret)
      .join('[REDACTED]');
  }

  // Redact common authorization headers.
  message = message.replace(
    /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi,
    'Bearer [REDACTED]'
  );

  // Redact PostgreSQL connection credentials.
  message = message.replace(
    /(postgres(?:ql)?:\/\/)[^@\s]+@/gi,
    '$1[REDACTED]@'
  );

  // Redact JWT-like values.
  message = message.replace(
    /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,
    '[REDACTED_JWT]'
  );

  // Redact GreenPlus session tokens.
  message = message.replace(
    /\bgp(?:c1|v1)\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,
    '[REDACTED_SESSION]'
  );

  // Redact sensitive environment assignments.
  message = message.replace(
    /((?:[A-Z0-9_]*(?:SECRET|PASSWORD|TOKEN|PRIVATE_KEY|SERVICE_ROLE_KEY|GATEWAY_KEY|IDENTITY_KEY|STORAGE_HTTP_KEY|API_KEY))\s*=\s*)[^\r\n]+/gi,
    '$1[REDACTED]'
  );

  return message;
}

function writeLog(level, ...args) {
  if (!loggingEnabled) return;

  const message = redactSecrets(format(...args));

  const entry =
    `[${new Date().toISOString()}] ` +
    `[${level}] ` +
    `${message}\n`;

  try {
    appendFileSync(logFile, entry, 'utf8');
    appendFileSync(latestLogFile, entry, 'utf8');

    const errorLevels = [
      'WARN',
      'ERROR',
      'FATAL',
      'NODE_WARNING',
      'STACK_TRACE',
    ];

    if (errorLevels.includes(level)) {
      appendFileSync(errorLogFile, entry, 'utf8');
      appendFileSync(latestErrorLogFile, entry, 'utf8');
    }
  } catch (error) {
    originalConsole.error(
      '[GreenPlus] Failed to write log:',
      redactSecrets(error.message)
    );
  }
}

function initializeLogging() {
  if (loggingEnabled) return;

  try {
    registerSecrets(process.env);

    mkdirSync(logDir, { recursive: true });

    writeFileSync(logFile, '', 'utf8');
    writeFileSync(errorLogFile, '', 'utf8');
    writeFileSync(latestLogFile, '', 'utf8');
    writeFileSync(latestErrorLogFile, '', 'utf8');

    loggingEnabled = true;

    console.log = (...args) => {
      originalConsole.log(
        redactSecrets(format(...args))
      );
      writeLog('INFO', ...args);
    };

    console.info = (...args) => {
      originalConsole.info(
        redactSecrets(format(...args))
      );
      writeLog('INFO', ...args);
    };

    console.warn = (...args) => {
      originalConsole.warn(
        redactSecrets(format(...args))
      );
      writeLog('WARN', ...args);
    };

    console.error = (...args) => {
      originalConsole.error(
        redactSecrets(format(...args))
      );
      writeLog('ERROR', ...args);
    };

    console.debug = (...args) => {
      originalConsole.debug(
        redactSecrets(format(...args))
      );
      writeLog('DEBUG', ...args);
    };

    // Capture Node.js runtime warnings.
    process.on('warning', warning => {
      writeLog(
        'NODE_WARNING',
        warning.stack || warning.message
      );
    });

    // Capture fatal exceptions without suppressing
    // Node.js default exception handling.
    process.on('uncaughtExceptionMonitor', error => {
      writeLog(
        'FATAL',
        error.stack || String(error)
      );
    });

    // Record the final process exit status.
    process.on('exit', code => {
      writeLog(
        code === 0 ? 'INFO' : 'ERROR',
        `Process exited with code ${code}`
      );
    });

    console.log(
      '============================================================'
    );

    console.log(
      '[GreenPlus] Development session started'
    );

    console.log(
      `[GreenPlus] Session ID: ${sessionId}`
    );

    console.log(
      `[GreenPlus] Node.js: ${process.version}`
    );

    console.log(
      `[GreenPlus] Platform: ${process.platform}`
    );

    console.log(
      `[GreenPlus] Architecture: ${process.arch}`
    );

    console.log(
      `[GreenPlus] Process ID: ${process.pid}`
    );

    console.log(
      `[GreenPlus] Workspace: ${root}`
    );

    console.log(
      `[GreenPlus] Full log: ${logFile}`
    );

    console.log(
      `[GreenPlus] Error log: ${errorLogFile}`
    );

    console.log(
      '============================================================'
    );
  } catch (error) {
    originalConsole.warn(
      '[GreenPlus] Could not initialize persistent logging:',
      redactSecrets(error.message)
    );
  }
}

// ============================================================
// STARTUP GUIDANCE
// ============================================================

export function startupGuidance(env) {
  if (selectBackend(env) === 'docker-multitenant') {
    return [
      '[GreenPlus] Docker mode selected; no Supabase fallback was started.',
      '[GreenPlus] Prepare missing local services and credentials with npm run update, then retry npm run dev.',
    ];
  }

  return [
    '[GreenPlus] Configure Supabase Online, then start or reconcile the three-tier stack with npm run docker:tier.',
  ];
}

// ============================================================
// SUPABASE ONLINE ENVIRONMENT
// ============================================================

export function onlineDockerWebEnv(base) {
  assertApplicationBackend(base);

  if (
    !base.NEXT_PUBLIC_SUPABASE_URL ||
    !base.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    !base.SUPABASE_SERVICE_ROLE_KEY
  ) {
    throw new Error(
      'Configure the Supabase Online URL, anon key, and service-role key in .env or .env.local.'
    );
  }

  const urls = [
    base.NEXT_PUBLIC_SUPABASE_URL,
    base.SUPABASE_URL,
  ].filter(Boolean);

  let origin;

  for (const value of urls) {
    let url;

    try {
      url = new URL(value);
    } catch {
      throw new Error(
        'Supabase Online URL must be a valid HTTPS URL.'
      );
    }

    const host = url.hostname.toLowerCase();

    if (
      url.protocol !== 'https:' ||
      url.pathname !== '/' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host === '::1' ||
      host === '[::1]' ||
      /^127(?:\.\d{1,3}){3}$/.test(host)
    ) {
      throw new Error(
        'npm run dev only accepts an HTTPS Supabase Online URL; local Supabase is disabled.'
      );
    }

    if (origin && url.origin !== origin) {
      throw new Error(
        'NEXT_PUBLIC_SUPABASE_URL and SUPABASE_URL must point to the same Supabase Online origin.'
      );
    }

    origin = url.origin;
  }

  const env = {
    ...base,

    GREENPLUS_BACKEND: 'supabase-online',

    GREENPLUS_DOCKER: 'false',

    GREENPLUS_TENANCY_DEMO: 'true',

    GREENPLUS_DOCKER_REMOTE_ENABLED: 'false',

    GREENPLUS_DOCKER_INTERNAL_ENABLED: 'false',

    GREENPLUS_TENANT_DATA_READ_PRODUCTS: 'false',

    GREENPLUS_TENANT_DATA_READ_CATEGORIES: 'false',

    GREENPLUS_AI_RUNTIME: 'docker',

    GREENPLUS_AI_SERVICE_URL: 'http://127.0.0.1:8100',
  };

  assertApplicationBackend(env);

  return env;
}

// ============================================================
// DOCKER MULTITENANT ENVIRONMENT
// ============================================================

export function dockerWebEnv(
  base,
  {
    canonical,
    identity,
    storageKey,
  } = {}
) {
  const authSecret =
    base.AUTH_HANDOFF_SECRET ||
    base.AUTH_SESSION_SECRET;

  if (
    !/^[a-f0-9]{64}$/.test(
      canonical?.CANONICAL_GATEWAY_KEY ?? ''
    ) ||
    !/^[a-f0-9]{64}$/.test(
      identity?.CANONICAL_IDENTITY_KEY ?? ''
    ) ||
    !/^[a-f0-9]{64}$/.test(
      storageKey ?? ''
    ) ||
    Buffer.byteLength(authSecret ?? '') < 32
  ) {
    throw new Error(
      'Docker application configuration is incomplete; run npm run update to prepare canonical identity, gateway, Storage, and auth credentials.'
    );
  }

  const env = {
    ...base,

    GREENPLUS_BACKEND: 'docker-multitenant',

    GREENPLUS_DOCKER: 'true',

    GreenPlus_Docker: 'true',

    GREENPLUS_TENANCY_DEMO: 'false',

    GREENPLUS_DOCKER_REMOTE_ENABLED: 'false',

    GREENPLUS_DOCKER_INTERNAL_ENABLED: 'false',

    GREENPLUS_DOCKER_GATEWAY_URL: '',

    GREENPLUS_DOCKER_GATEWAY_KEY: '',

    GREENPLUS_DOCKER_GATEWAY_HOST: '',

    GREENPLUS_CANONICAL_GATEWAY_URL:
      'http://127.0.0.1:4200',

    GREENPLUS_CANONICAL_GATEWAY_KEY:
      canonical.CANONICAL_GATEWAY_KEY,

    GREENPLUS_CANONICAL_IDENTITY_KEY:
      identity.CANONICAL_IDENTITY_KEY,

    GREENPLUS_STORAGE_HTTP_KEY:
      storageKey,

    GREENPLUS_STORAGE_PUBLIC_ORIGIN:
      base.GREENPLUS_STORAGE_PUBLIC_ORIGIN ||
      'http://localhost:8340',

    GREENPLUS_AI_RUNTIME:
      'docker',

    GREENPLUS_AI_SERVICE_URL:
      'http://127.0.0.1:8100',
  };

  // Explicitly disable Supabase endpoints and credentials.
  // Unmigrated Docker routes must fail closed instead of
  // silently reaching Supabase Online.
  for (const key of [
    'NEXT_PUBLIC_SUPABASE_URL',
    'NEXT_PUBLIC_SUPABASE_ANON_KEY',
    'SUPABASE_URL',
    'SUPABASE_ANON_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
    'GREENPLUS_SUPABASE_INTERNAL_URL',
  ]) {
    env[key] = '';
  }

  assertApplicationBackend(env);

  return env;
}

// ============================================================
// DOCKER CONFIGURATION
// ============================================================

function configuredDockerWebEnv(base) {
  console.log(
    '[GreenPlus] Loading canonical Docker configuration...'
  );

  const secretsPath = resolve(
    root,
    'docker/three-tier/.env'
  );

  const canonical = ensureCanonicalSecrets(
    secretsPath,
    false
  );

  registerSecrets(canonical);

  const identity = ensureIdentitySecrets(
    secretsPath,
    false
  );

  registerSecrets(identity);

  const local = localServiceEnv({
    create: false,
  });

  registerSecrets(local);

  const storage = JSON.parse(
    readFileSync(
      local.GP_STORAGE_HTTP_CONFIG,
      'utf8'
    )
  );

  registerSecrets({
    STORAGE_HTTP_KEY: storage.key,
  });

  const env = dockerWebEnv(base, {
    canonical,
    identity,
    storageKey: storage.key,
  });

  registerSecrets(env);

  console.log(
    '[GreenPlus] Canonical Gateway configuration loaded.'
  );

  console.log(
    '[GreenPlus] Canonical Identity configuration loaded.'
  );

  console.log(
    '[GreenPlus] Storage configuration loaded.'
  );

  console.log(
    '[GreenPlus] Docker backend configuration validated.'
  );

  return env;
}

// ============================================================
// CLI, PROVISIONER & NON-BUILD RUNTIME PREPARATION
// ============================================================

export function parseDevCliArgs(argv = []) {
  let portal = null;
  let prewarm = false;

  for (const arg of argv) {
    const portalMatch = String(arg).match(/^--portal=(admin|manager|shipper|client)$/);
    if (portalMatch) {
      if (portal) {
        throw new Error('Specify at most one --portal=admin|manager|shipper|client flag.');
      }
      portal = portalMatch[1];
      continue;
    }

    if (arg === '--prewarm') {
      prewarm = true;
      continue;
    }

    throw new Error('Use npm run dev [-- --portal=admin|manager|shipper|client] [--prewarm]');
  }

  return { portal, prewarm };
}

export async function verifyProvisionerHealth(url, fetcher = fetch, timeoutMs = 3000) {
  try {
    const response = await fetcher(url, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      return false;
    }
    const payload = await response.json().catch(() => null);
    return (
      payload?.status === 'live' &&
      payload?.service === 'canonical-provision-orchestrator'
    );
  } catch {
    return false;
  }
}

export async function ensureProvisionOrchestrator({
  port = 4210,
  host = '127.0.0.1',
  identityKey,
  gatewayBase = 'http://127.0.0.1:4200',
  childEnv,
  createServerFn = createProvisionServer,
  fetcher = fetch,
  timeoutMs = 3000,
} = {}) {
  const healthUrl = `http://${host}:${port}/health`;
  const provisionUrl = `http://${host}:${port}/v1/provision`;
  const server = createServerFn({
    identityKey,
    gatewayBase,
    childEnv,
  });

  const listenResult = await new Promise((resolveListen, rejectListen) => {
    const onError = (error) => {
      server.off('listening', onListening);
      resolveListen({ ok: false, error });
    };
    const onListening = () => {
      server.off('error', onError);
      resolveListen({ ok: true });
    };
    server.once('error', onError);
    server.once('listening', onListening);
    try {
      server.listen(port, host);
    } catch (error) {
      server.off('error', onError);
      server.off('listening', onListening);
      rejectListen(error);
    }
  });

  if (listenResult.ok) {
    const healthy = await verifyProvisionerHealth(healthUrl, fetcher, timeoutMs);
    if (!healthy) {
      await new Promise(resolveClose => server.close(resolveClose)).catch(() => {});
      throw new Error(
        `Provision Orchestrator bound to ${host}:${port} but failed /health verification; refusing to advertise an unverified URL.`,
      );
    }
    return {
      mode: 'started',
      server,
      url: provisionUrl,
      healthUrl,
      port,
    };
  }

  if (listenResult.error?.code === 'EADDRINUSE') {
    const existingOk = await verifyProvisionerHealth(healthUrl, fetcher, timeoutMs);
    if (existingOk) {
      return {
        mode: 'reused',
        server: null,
        url: provisionUrl,
        healthUrl,
        port,
      };
    }
    throw new Error(
      `Provision Orchestrator port ${port} is occupied by a non-GreenPlus process; refusing to advertise an unverified URL.`,
    );
  }

  throw new Error(
    `Provision Orchestrator failed to listen on ${host}:${port}: ${listenResult.error?.message || listenResult.error?.code || 'unknown error'}`,
  );
}

function logServiceSummary(snapshots, log) {
  const list = Object.values(snapshots ?? {});
  if (!list.length) return;
  const reused = list.filter(s => s.action === 'reused').length;
  const resumed = list.filter(s => s.action === 'resumed').length;
  log(`[GreenPlus] Docker summary: ${reused} reused, ${resumed} resumed (0 builds, 0 pulls, 0 volume resets).`);
  for (const s of list) {
    const portInfo = s.port ? ` :${s.port}` : '';
    const cacheInfo = s.cacheStatus ? ` [${s.cacheStatus}]` : '';
    const idInfo = s.shortId ? ` (${s.shortId})` : '';
    log(
      `[GreenPlus]  - ${s.service}${idInfo}${portInfo}: ${s.status} / health=${s.health} (${s.startupDurationMs}ms)${cacheInfo}`,
    );
  }
}

export async function prepareDockerMultitenantRuntime({
  rootDir = root,
  base = {},
  webEnv,
  aiEnv = aiComposeEnvironment(),
  aiIsConfigured = aiConfigured(),
  runDocker = defaultRunDocker,
  fetcher = fetch,
  checkTcp = defaultCheckTcp,
  inspectDeps = inspectDependencyCache,
  inspectNext = inspectNextCaches,
  createServerFn = createProvisionServer,
  ensureProvisioner = ensureProvisionOrchestrator,
  resumePlan = resumeServicePlan,
  resumeDynamic = resumeActiveDynamicTenants,
  log = console.log,
  warn = console.warn,
} = {}) {
  const deps = inspectDeps(rootDir);
  const next = inspectNext(rootDir);
  log(`[GreenPlus] Dependency cache: ${deps.status} | Next caches: admin=${next['web-admin'].status}, manager=${next['web-manager'].status}, shipper=${next['web-shipper'].status}, client=${next['web-client'].status}`);
  if (['DRIFTED','UNVERIFIED'].includes(deps.status)) {
    warn(`[GreenPlus] ${deps.hint}`);
  }
  if (deps.status === 'MISSING') {
    throw new Error(deps.hint);
  }

  const daemon = checkDockerDaemon({ runDocker });
  if (!daemon.available) {
    throw new Error(`Docker Desktop/daemon is unavailable: ${daemon.error}. Start Docker Desktop and retry.`);
  }

  const requireAI = base.GREENPLUS_REQUIRE_AI_DOCKER === 'true';
  const stages = buildCanonicalServiceSpecs({
    aiEnv,
    aiConfigured: aiIsConfigured,
    requireAI,
    includeExtras: true,
    requireDbAdmin: false,
    gatewayKey: webEnv.GREENPLUS_CANONICAL_GATEWAY_KEY,
    storageKey: webEnv.GREENPLUS_STORAGE_HTTP_KEY,
  });

  const planResult = await resumePlan(stages, {
    runDocker,
    fetcher,
    checkTcp,
    onEvent: ({ service, status, action }) => {
      log(`[GreenPlus] Docker ${service}: ${status}${action ? ` (${action})` : ''}`);
    },
  });
  logServiceSummary(planResult.snapshots, log);

  const dynamicTenants = resumeDynamic({ runDocker });
  if (dynamicTenants.checked && (dynamicTenants.resumed.length || dynamicTenants.reused.length)) {
    log(
      `[GreenPlus] Dynamic tenants: ${dynamicTenants.reused.length} reused, ${dynamicTenants.resumed.length} resumed.`,
    );
  }

  const aiSnap = planResult.snapshots['ai-assist'];
  let withAI = false;
  if (aiSnap && (aiSnap.status === 'HEALTHY' || aiSnap.status === 'RUNNING')) {
    withAI = true;
    webEnv.GREENPLUS_AI_RUNTIME = 'docker';
    if (aiSnap.sourceDrift) {
      warn(
        '[GreenPlus] AI source/Dockerfile changed since image build; reusing existing ai-assist container. Run npm run docker:ai:update to rebuild.',
      );
    }
  } else {
    webEnv.GREENPLUS_AI_RUNTIME = 'serverless';
    const aiReason = aiSnap?.reason || 'Optional AI Docker unavailable';
    const recovery = aiSnap?.status === 'DISABLED' ? '' : ' Run npm run docker:ai:update when you want local AI Docker.';
    warn(`[GreenPlus] AI Assist (${aiSnap?.status ?? 'DISABLED'}): ${aiReason}; using serverless fallback.${recovery}`);
  }

  const dbAdminSnap = planResult.snapshots['db-admin'];
  if (dbAdminSnap && ['MISSING', 'NEEDS_UPDATE', 'UNHEALTHY', 'ERROR'].includes(dbAdminSnap.status)) {
    warn(`[GreenPlus] Optional pgAdmin (${dbAdminSnap.status}): ${dbAdminSnap.reason || 'not running'}.`);
  }

  let provisioner = null;
  const provisionPort = Number(webEnv.GREENPLUS_PROVISIONER_PORT || 4210);
  if (!webEnv.GREENPLUS_PROVISIONER_URL) {
    provisioner = await ensureProvisioner({
      port: provisionPort,
      host: '127.0.0.1',
      identityKey: webEnv.GREENPLUS_CANONICAL_IDENTITY_KEY,
      gatewayBase: webEnv.GREENPLUS_CANONICAL_GATEWAY_URL || 'http://127.0.0.1:4200',
      childEnv: webEnv,
      createServerFn,
      fetcher,
    });
    webEnv.GREENPLUS_PROVISIONER_URL = provisioner.url;
    log(
      `[GreenPlus] Provision Orchestrator (${provisioner.mode}): http://127.0.0.1:${provisionPort}`,
    );
  }

  return {
    webEnv,
    withAI,
    snapshots: planResult.snapshots,
    dynamicTenants,
    provisioner,
    cacheReport: { deps, next },
  };
}

export async function prepareSupabaseOnlineRuntime({
  rootDir = root,
  base = {},
  webEnv,
  aiEnv = aiComposeEnvironment(),
  aiIsConfigured = aiConfigured(),
  runDocker = defaultRunDocker,
  fetcher = fetch,
  checkTcp = defaultCheckTcp,
  inspectDeps = inspectDependencyCache,
  inspectNext = inspectNextCaches,
  resumePlan = resumeServicePlan,
  log = console.log,
  warn = console.warn,
} = {}) {
  const deps = inspectDeps(rootDir);
  const next = inspectNext(rootDir);
  log(`[GreenPlus] Dependency cache: ${deps.status} | Next caches: admin=${next['web-admin'].status}, manager=${next['web-manager'].status}, shipper=${next['web-shipper'].status}, client=${next['web-client'].status}`);
  if (['DRIFTED','UNVERIFIED'].includes(deps.status)) {
    warn(`[GreenPlus] ${deps.hint}`);
  }
  if (deps.status === 'MISSING') {
    throw new Error(deps.hint);
  }

  let withAI = false;
  const snapshots = {};

  if (!aiIsConfigured || base.GREENPLUS_ONLINE_AI_DOCKER === 'false') {
    webEnv.GREENPLUS_AI_RUNTIME = 'serverless';
    snapshots['ai-assist'] = {
      service: 'ai-assist',
      label: 'AI Assist',
      port: 8100,
      status: 'DISABLED',
      health: 'none',
      cacheStatus: 'DISABLED',
      reason: 'Optional AI Docker disabled; using serverless AI.',
    };
    log('[GreenPlus] Optional AI Assist: DISABLED (using serverless AI; Docker not required).');
  } else {
    const daemon = checkDockerDaemon({ runDocker });
    if (!daemon.available) {
      webEnv.GREENPLUS_AI_RUNTIME = 'serverless';
      snapshots['ai-assist'] = {
        service: 'ai-assist',
        label: 'AI Assist',
        port: 8100,
        status: 'DISABLED',
        health: 'none',
        cacheStatus: 'DOCKER_UNAVAILABLE',
        reason: `Docker unavailable (${daemon.error}); using serverless AI fallback.`,
      };
      warn('[GreenPlus] Optional AI Docker skipped because Docker daemon is unavailable; continuing with serverless AI.');
    } else {
      const result = await resumePlan(
        [[buildAiServiceSpec({ aiEnv, aiConfigured: true, requireAI: false })]],
        { runDocker, fetcher, checkTcp },
      );
      Object.assign(snapshots, result.snapshots);
      const aiSnap = result.snapshots['ai-assist'];
      if (aiSnap && (aiSnap.status === 'HEALTHY' || aiSnap.status === 'RUNNING')) {
        withAI = true;
        webEnv.GREENPLUS_AI_RUNTIME = 'docker';
        logServiceSummary(result.snapshots, log);
        if (aiSnap.sourceDrift) {
          warn('[GreenPlus] AI source changed since image build; reusing existing ai-assist. Run npm run docker:ai:update when ready.');
        }
      } else {
        webEnv.GREENPLUS_AI_RUNTIME = 'serverless';
        warn(
          `[GreenPlus] Optional AI Assist (${aiSnap?.status ?? 'MISSING'}): ${aiSnap?.reason || 'not ready'}; Supabase Online continuing with serverless AI. Run npm run docker:ai:update if needed.`,
        );
      }
    }
  }

  return {
    webEnv,
    withAI,
    withLab: false,
    withExtras: false,
    snapshots,
    cacheReport: { deps, next },
  };
}

function triggerOptionalBackgroundPrewarm({ rootDir, portal, enabled, log }) {
  if (!enabled) return null;
  const args = [resolve(rootDir, 'scripts/dev-prewarm.mjs'), ...(portal ? [`--portal=${portal}`] : [])];
  log('[GreenPlus] Scheduling background incremental route prewarm...');
  const child = spawn(process.execPath, args, {
    cwd: rootDir,
    stdio: ['ignore', 'ignore', 'pipe'],
    windowsHide: true,
  });
  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data', chunk => {
    const trimmed = String(chunk).trim();
    if (trimmed) console.warn(`[prewarm] ${trimmed}`);
  });
  return child;
}

// ============================================================
// MAIN STARTUP
// ============================================================

export async function main() {
  initializeLogging();

  const startedAt = Date.now();

  let base;
  let provider = 'unknown';
  let stage = 'initialization';

  try {
    // --------------------------------------------------------
    // Load environment
    // --------------------------------------------------------

    stage = 'load-environment';

    console.log(
      '[GreenPlus] Loading root environment...'
    );

    base = rootEnv();

    registerSecrets(base);

    if (base.GREENPLUS_LOCAL_DATA_DIR) {
      process.env.GREENPLUS_LOCAL_DATA_DIR =
        base.GREENPLUS_LOCAL_DATA_DIR;
    }

    // --------------------------------------------------------
    // Backend selection
    // --------------------------------------------------------

    stage = 'select-backend';

    provider = selectBackend(base);

    console.log(
      `[GreenPlus] Selected backend: ${provider}`
    );

    console.log(
      `[GreenPlus] GREENPLUS_DOCKER=${
        base.GREENPLUS_DOCKER ?? '(not configured)'
      }`
    );

    // --------------------------------------------------------
    // Portal selection
    // --------------------------------------------------------

    stage = 'select-portal';

    const { portal, prewarm } = parseDevCliArgs(process.argv.slice(2));
    const prewarmEnabled = prewarm || base.GREENPLUS_PREWARM === 'true';

    console.log(
      `[GreenPlus] Selected portals: ${
        portal || 'admin, manager, shipper, client'
      }`
    );

    // ========================================================
    // DOCKER MULTITENANT MODE
    // ========================================================

    if (provider === 'docker-multitenant') {
      console.log(
        '============================================================'
      );

      console.log(
        '[GreenPlus] Starting Docker Multi-tenancy Mode'
      );

      console.log(
        '============================================================'
      );

      stage = 'configure-docker-backend';

      const webEnv = configuredDockerWebEnv(base);

      stage = 'inspect-and-resume-docker';

      const prepared = await prepareDockerMultitenantRuntime({
        rootDir: root,
        base,
        webEnv,
      });

      console.log(
        '[GreenPlus] Docker development ready: canonical three-tier data, identity, Storage, optional AI, and selected GreenPlus portals.'
      );

      console.log(
        '[GreenPlus] Canonical Gateway: http://127.0.0.1:4200'
      );

      console.log(
        `[GreenPlus] Storage: ${webEnv.GREENPLUS_STORAGE_PUBLIC_ORIGIN}`
      );

      if (prepared.withAI) {
        console.log(
          '[GreenPlus] AI Service: http://127.0.0.1:8100'
        );
      }

      // ------------------------------------------------------
      // Web workspace
      // ------------------------------------------------------

      stage = 'run-docker-workspace';

      console.log(
        '[GreenPlus] Launching GreenPlus portals in Docker mode...'
      );

      console.log(
        '[GreenPlus] Admin: http://localhost:3000'
      );

      console.log(
        '[GreenPlus] Manager/Employee: http://localhost:3001'
      );
      console.log(
        '[GreenPlus] Shipper: http://localhost:3002'
      );

      console.log(
        '[GreenPlus] Client: http://localhost:3003'
      );

      console.log(
        `[GreenPlus] Pre-launch initialization completed in ${
          ((Date.now() - startedAt) / 1000).toFixed(2)
        } seconds.`
      );

      const prewarmChild = triggerOptionalBackgroundPrewarm({
        rootDir: root,
        portal,
        enabled: prewarmEnabled,
        log: console.log,
      });

      try {
        await runWorkspace({
          root,
          withAI: prepared.withAI,
          withLab: true,
          withExtras: true,
          canonical: true,
          portal,
          webEnv,
          serviceSnapshots: prepared.snapshots,
          cacheReport: prepared.cacheReport,
        });
      } finally {
        if (prewarmChild && !prewarmChild.killed) {
          try { prewarmChild.kill(); } catch {}
        }
        if (prepared.provisioner?.server) {
          prepared.provisioner.server.close();
        }
      }

      stage = 'workspace-returned';

      console.log(
        '[GreenPlus] Docker workspace launcher returned.'
      );

      return;
    }

    // ========================================================
    // SUPABASE ONLINE MODE
    // ========================================================

    console.log(
      '============================================================'
    );

    console.log(
      '[GreenPlus] Starting Supabase Online Mode'
    );

    console.log(
      '============================================================'
    );

    stage = 'configure-online-backend';

    const webEnv = onlineDockerWebEnv(base);

    registerSecrets(webEnv);

    console.log(
      '[GreenPlus] Supabase Online configuration validated.'
    );

    stage = 'prepare-online-runtime';

    const onlinePrepared = await prepareSupabaseOnlineRuntime({
      rootDir: root,
      base,
      webEnv,
    });

    // --------------------------------------------------------
    // Web workspace
    // --------------------------------------------------------

    stage = 'run-online-workspace';

    console.log(
      '[GreenPlus] Launching GreenPlus portals in Supabase Online mode...'
    );

    console.log(
      '[GreenPlus] Admin: http://localhost:3000'
    );

    console.log(
      '[GreenPlus] Manager/Employee: http://localhost:3001'
      );
      console.log(
        '[GreenPlus] Shipper: http://localhost:3002'
    );

    console.log(
      '[GreenPlus] Client: http://localhost:3003'
    );

    console.log(
      `[GreenPlus] Pre-launch initialization completed in ${
        ((Date.now() - startedAt) / 1000).toFixed(2)
      } seconds.`
    );

    const prewarmChild = triggerOptionalBackgroundPrewarm({
      rootDir: root,
      portal,
      enabled: prewarmEnabled,
      log: console.log,
    });

    try {
      await runWorkspace({
        root,
        withAI: onlinePrepared.withAI,
        withLab: false,
        withExtras: false,
        portal,
        webEnv,
        serviceSnapshots: onlinePrepared.snapshots,
        cacheReport: onlinePrepared.cacheReport,
      });
    } finally {
      if (prewarmChild && !prewarmChild.killed) {
        try { prewarmChild.kill(); } catch {}
      }
    }

    stage = 'workspace-returned';

    console.log(
      '[GreenPlus] Supabase Online workspace launcher returned.'
    );

  } catch (error) {
    // ========================================================
    // ERROR HANDLING
    // ========================================================

    const message =
      error?.message || String(error);

    const stack =
      error?.stack || message;

    console.error(
      '============================================================'
    );

    console.error(
      `[GreenPlus] BLOCKED: ${message}`
    );

    console.error(
      `[GreenPlus] Backend: ${provider}`
    );

    console.error(
      `[GreenPlus] Failed stage: ${stage}`
    );

    console.error(
      `[GreenPlus] Elapsed time: ${
        ((Date.now() - startedAt) / 1000).toFixed(2)
      } seconds`
    );

    if (error?.code !== undefined) {
      console.error(
        `[GreenPlus] Error code: ${error.code}`
      );
    }

    if (error?.status !== undefined) {
      console.error(
        `[GreenPlus] Error status: ${error.status}`
      );
    }

    writeLog('STACK_TRACE', stack);

    if (error?.cause) {
      writeLog(
        'STACK_TRACE',
        'Caused by:',
        error.cause?.stack ||
        error.cause?.message ||
        String(error.cause)
      );
    }

    try {
      const guidanceEnv = base || rootEnv();

      registerSecrets(guidanceEnv);

      for (const line of startupGuidance(guidanceEnv)) {
        console.error(line);
      }
    } catch (guidanceError) {
      console.error(
        '[GreenPlus] Failed to generate startup guidance:',
        guidanceError.message
      );

      writeLog(
        'STACK_TRACE',
        guidanceError.stack ||
        String(guidanceError)
      );
    }

    if (loggingEnabled) {
      console.error(
        `[GreenPlus] Full log: ${logFile}`
      );

      console.error(
        `[GreenPlus] Error log: ${errorLogFile}`
      );

      console.error(
        `[GreenPlus] Latest errors: ${latestErrorLogFile}`
      );
    }

    console.error(
      '============================================================'
    );

    process.exitCode = 1;
  }
}

// ============================================================
// ENTRY POINT
// ============================================================

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await main();
}
