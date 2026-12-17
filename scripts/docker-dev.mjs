
 // Start the selected application backend and all requested GreenPlus portals.
import {
  ensureAI,
  aiConfigured,
  startExisting,
  localServiceEnv,
} from './docker-ops.mjs';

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

    const portalArg = process.argv
      .slice(2)
      .find(arg =>
        /^--portal=(admin|shipper|client)$/.test(arg)
      );

    if (
      process.argv.length > 2 &&
      (
        !portalArg ||
        process.argv.slice(2).length !== 1
      )
    ) {
      throw new Error(
        'Use npm run dev [-- --portal=admin|shipper|client]'
      );
    }

    const portal =
      portalArg?.split('=')[1] ?? null;

    console.log(
      `[GreenPlus] Selected portals: ${
        portal || 'admin, shipper, client'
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

      // ------------------------------------------------------
      // AI Service
      // ------------------------------------------------------

      stage = 'configure-ai';

      const withAI = aiConfigured();

      console.log(
        `[GreenPlus] AI Docker configured: ${withAI}`
      );

      if (withAI) {
        stage = 'start-ai-container';

        console.log(
          '[GreenPlus] Checking AI container...'
        );

        const aiState = ensureAI();

        console.log(
          `[GreenPlus] AI container state: ${aiState}`
        );

        if (aiState === 'created') {
          console.log(
            '[GreenPlus] AI container was missing; built and started ai-assist.'
          );
        }

        if (aiState === 'updated') {
          console.log(
            '[GreenPlus] AI container configuration changed; rebuilt and recreated ai-assist.'
          );
        }
      } else {
        webEnv.GREENPLUS_AI_RUNTIME = 'serverless';

        console.warn(
          '[GreenPlus] AI Docker is disabled because GREENPLUS_AI_SERVICE_KEY is not configured.'
        );
      }

      // ------------------------------------------------------
      // Docker infrastructure
      // ------------------------------------------------------

      stage = 'start-canonical-services';

      console.log(
        '[GreenPlus] Starting existing canonical Docker services...'
      );

      await startExisting({
        canonical: true,
        withAI,
        withExtras: true,
      });

      console.log(
        '[GreenPlus] Canonical Docker service startup completed.'
      );

      console.log(
        '[GreenPlus] Docker development ready: canonical three-tier data, identity, Storage, AI when configured, and the selected GreenPlus portals.'
      );

      console.log(
        '[GreenPlus] Canonical Gateway: http://127.0.0.1:4200'
      );

      console.log(
        `[GreenPlus] Storage: ${webEnv.GREENPLUS_STORAGE_PUBLIC_ORIGIN}`
      );

      if (withAI) {
        console.log(
          '[GreenPlus] AI Service: http://127.0.0.1:8100'
        );
      }

      let provisionServer = null;
      const provisionPort = Number(webEnv.GREENPLUS_PROVISIONER_PORT || 4210);
      if (!webEnv.GREENPLUS_PROVISIONER_URL) {
        webEnv.GREENPLUS_PROVISIONER_URL = `http://127.0.0.1:${provisionPort}/v1/provision`;
        provisionServer = createProvisionServer({
          identityKey: webEnv.GREENPLUS_CANONICAL_IDENTITY_KEY,
          childEnv: webEnv,
        });
        await new Promise((resolveStart) => {
          provisionServer.once('error', () => {
            provisionServer = null;
            resolveStart();
          });
          provisionServer.listen(provisionPort, '127.0.0.1', () => {
            console.log(`[GreenPlus] Provision Orchestrator: http://127.0.0.1:${provisionPort}`);
            resolveStart();
          });
        });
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
        '[GreenPlus] Shipper: http://localhost:3001'
      );

      console.log(
        '[GreenPlus] Client: http://localhost:3002'
      );

      console.log(
        `[GreenPlus] Pre-launch initialization completed in ${
          ((Date.now() - startedAt) / 1000).toFixed(2)
        } seconds.`
      );

      try {
        await runWorkspace({
          root,
          withAI,
          withLab: true,
          withExtras: true,
          canonical: true,
          portal,
          webEnv,
        });
      } finally {
        if (provisionServer) {
          provisionServer.close();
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

    // --------------------------------------------------------
    // AI Service
    // --------------------------------------------------------

    stage = 'start-ai-container';

    console.log(
      '[GreenPlus] Checking AI container...'
    );

    const aiState = ensureAI();

    console.log(
      `[GreenPlus] AI container state: ${aiState}`
    );

    if (aiState === 'created') {
      console.log(
        '[GreenPlus] AI container was missing; built and started ai-assist.'
      );
    }

    if (aiState === 'updated') {
      console.log(
        '[GreenPlus] AI container configuration changed; rebuilt and recreated ai-assist.'
      );
    }

    // --------------------------------------------------------
    // Docker infrastructure
    // --------------------------------------------------------

    stage = 'start-online-support-services';

    console.log(
      '[GreenPlus] Starting Docker support services...'
    );

    await startExisting({
      withAI: true,
      withExtras: false,
    });

    console.log(
      '[GreenPlus] Docker support service startup completed.'
    );

    console.log(
      '[GreenPlus] Docker development ready: three-tier data services + AI; web portals use Supabase Online.'
    );

    console.log(
      '[GreenPlus] AI Docker service: http://127.0.0.1:8100 (packages/ai-core is a library, not a container).'
    );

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
      '[GreenPlus] Shipper: http://localhost:3001'
    );

    console.log(
      '[GreenPlus] Client: http://localhost:3002'
    );

    console.log(
      `[GreenPlus] Pre-launch initialization completed in ${
        ((Date.now() - startedAt) / 1000).toFixed(2)
      } seconds.`
    );

    await runWorkspace({
      root,
      withAI: true,
      withLab: true,
      withExtras: false,
      portal,
      webEnv,
    });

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
