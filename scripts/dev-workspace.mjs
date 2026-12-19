import { emitKeypressEvents } from 'node:readline';
import { PassThrough as InputStream } from 'node:stream';

import { spawn, fork, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createConnection } from 'node:net';

import {
  existsSync,
  readFileSync,
  mkdirSync,
  appendFileSync,
} from 'node:fs';

import { resolve } from 'node:path';
import { parseEnv, stripVTControlCharacters } from 'node:util';

import {
  canonicalArgs,
  extrasArgs,
  labArgs,
  aiArgs,
  localServiceEnv,
} from './docker-ops.mjs';

import {
  supabaseOnlineDatabaseReady,
} from '../packages/supabase-shared/src/readiness.mjs';
import { selectBackend } from '../packages/supabase-shared/src/backend-provider.mjs';

const MAX_LOG_LINES = 20000;
const DOCKER_LOG_TAIL = '20000';

const ANSI = {
  reset: '\x1b[0m',
  red: '\x1b[91m',
  yellow: '\x1b[93m',
  green: '\x1b[92m',
  cyan: '\x1b[96m',
  gray: '\x1b[90m',
  bold: '\x1b[1m',
  selected: '\x1b[44m\x1b[97m',

  clear: '\x1b[2J',
  home: '\x1b[H',

  hideCursor: '\x1b[?25l',
  showCursor: '\x1b[?25h',

  enterScreen: '\x1b[?1049h',
  leaveScreen: '\x1b[?1049l',

  enableMouse: '\x1b[?1000h\x1b[?1006h',
  disableMouse: '\x1b[?1006l\x1b[?1000l',
};

// ============================================================
// WORKSPACE TASKS
// ============================================================

export function workspaceTasks(
  withAI = true,
  withLab = true,
  {
    includeWeb = true,
    withExtras = withLab,
    includeDockerCheck = false,
    includeSupabaseCheck = false,
    canonical = false,
  } = {}
) {
  return [
    ...(includeWeb
      ? [
          { name: 'web-admin', port: 3000 },
          { name: 'web-manager', port: 3001 },
          { name: 'web-shipper', port: 3002 },
          { name: 'web-client', port: 3003 },
        ]
      : []),

    ...(withLab
      ? [
          {
            name: 'docker',
            label: 'Docker Gateway',
            service: canonical
              ? 'canonical-gateway'
              : 'gateway',
          },

          ...(!canonical
            ? [
                {
                  name: 'catalog-worker',
                  label: 'Catalog Worker',
                  worker: true,
                },
              ]
            : []),
        ]
      : []),

    ...(withLab && withExtras
      ? [
          { name: 'pgadmin', service: 'db-admin' },
          { name: 'storage', service: 'storage' },
        ]
      : []),

    ...(withAI
      ? [{ name: 'ai', service: 'ai-assist' }]
      : []),

    ...(includeDockerCheck && withLab
      ? [
          {
            name: 'test-docker-db',
            label: 'Test Docker DB',
            check: 'docker-db',
          },
        ]
      : []),

    ...(includeSupabaseCheck
      ? [
          {
            name: 'test-supabase-online',
            label: 'Test Supabase Online',
            check: 'supabase-online',
          },
        ]
      : []),
  ];
}

// ============================================================
// LOG UTILITIES
// ============================================================

export function safeLogLine(line) {
  return stripVTControlCharacters(String(line))
    .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '')
    .slice(0, 4000);
}

function createRedactor(...sources) {
  const secrets = new Set();

  for (const source of sources) {
    for (const [key, value] of Object.entries(source ?? {})) {
      if (
        /KEY|SECRET|PASSWORD|TOKEN|CREDENTIAL|DATABASE_URL/i.test(key) &&
        typeof value === 'string' &&
        value.length >= 8
      ) {
        secrets.add(value);
      }
    }
  }

  const values = [...secrets].sort(
    (a, b) => b.length - a.length
  );

  return function redact(input) {
    let text = String(input);

    for (const secret of values) {
      text = text.split(secret).join('[REDACTED]');
    }

    return text
      .replace(
        /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi,
        'Bearer [REDACTED]'
      )
      .replace(
        /(postgres(?:ql)?:\/\/)[^@\s]+@/gi,
        '$1[REDACTED]@'
      )
      .replace(
        /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,
        '[REDACTED_JWT]'
      )
      .replace(
        /\bgp(?:c1|v1)\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,
        '[REDACTED_SESSION]'
      )
      .replace(
        /((?:password|secret|token|api_key|service_role_key)["']?\s*[:=]\s*["']?)[^"',\s}]+/gi,
        '$1[REDACTED]'
      );
  };
}

function logLevel(text) {
  if (
    /\b(error|fatal|exception|failed|fail|blocked|panic)\b/i.test(text) ||
    /\b(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+\S+\s+[45]\d{2}\b/i.test(text)
  ) {
    return 'ERROR';
  }

  if (/\b(warning|warn|deprecated)\b/i.test(text)) {
    return 'WARN';
  }

  if (/\b(pass|ready|success|healthy)\b/i.test(text)) {
    return 'SUCCESS';
  }

  return 'INFO';
}

function colorLog(text) {
  switch (logLevel(text)) {
    case 'ERROR':
      return ANSI.red + text + ANSI.reset;

    case 'WARN':
      return ANSI.yellow + text + ANSI.reset;

    case 'SUCCESS':
      return ANSI.green + text + ANSI.reset;

    default:
      return text;
  }
}

export function workerStop(child) {
  if (child.connected) {
    try {
      child.send('greenplus:stop', () => {});
    } catch {
      // The worker also handles disconnection.
    }
  }
}

export function formatTabRows(
  tasks,
  selected,
  width = 80
) {
  const rows = [];

  let row = '';

  for (const [index, task] of tasks.entries()) {
    const key =
      index < 9
        ? String(index + 1)
        : index === 9
          ? '0'
          : ' ';

    const token =
      `${index === selected ? '>' : ' '}` +
      `[${key} ${task.label ?? task.name}]`;

    if (
      row &&
      row.length + token.length + 1 >
        Math.max(14, width - 2)
    ) {
      rows.push(row);
      row = '';
    }

    row += (row ? ' ' : '') + token;
  }

  if (row) {
    rows.push(row);
  }

  return rows;
}

export async function inspectPortalPort(
  port,
  expectedService,
  { checkPort = portIsListening, fetcher = fetch, timeoutMs = 2500, provider } = {},
) {
  const listening = await checkPort(port);
  if (!listening) {
    return {
      status: 'FREE',
      port,
      expectedService,
      service: null,
      ready: false,
      detail: 'port available',
    };
  }

  let detectedService = null;
  let healthOk = false;
  let httpStatus = null;

  try {
    const res = await fetcher(`http://127.0.0.1:${port}/api/health`, {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    httpStatus = res.status;
    const payload = await res.json().catch(() => null);
    detectedService = typeof payload?.service === 'string' ? payload.service : null;
    healthOk = res.ok && detectedService === expectedService && payload.status === 'ok';
  } catch (error) {
    return {
      status: 'COLLISION',
      port,
      expectedService,
      service: null,
      detectedService: null,
      ready: false,
      detail: `occupied by an unresponsive or non-GreenPlus process (${error?.message || 'probe failed'})`,
    };
  }

  if (!healthOk) {
    return {
      status: 'COLLISION',
      port,
      expectedService,
      service: detectedService,
      detectedService,
      ready: false,
      detail: detectedService
        ? `occupied by wrong GreenPlus service "${detectedService}" instead of "${expectedService}"`
        : `occupied by another application (HTTP ${httpStatus} on /api/health)`,
    };
  }

  let ready = false;
  try {
    const readyRes = await fetcher(`http://127.0.0.1:${port}/api/ready`, {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const readyPayload = await readyRes.json().catch(() => null);
    if (provider && readyPayload?.provider !== provider) {
      return {
        status: 'COLLISION', port, expectedService, service: detectedService, detectedService, ready: false,
        detail: 'the running portal did not verify the requested backend provider',
      };
    }
    ready = readyRes.ok && readyPayload?.service === expectedService && readyPayload.status === 'ready';
  } catch {
    ready = false;
  }

  return {
    status: 'EXISTING_PORTAL',
    port,
    expectedService,
    service: detectedService,
    detectedService,
    ready,
    detail: ready ? 'healthy & ready' : 'healthy (readiness pending)',
  };
}

export function formatTaskTelemetry(task) {
  const name = task.label ?? task.name;
  const containerStatus = task.containerStatus ?? task.status ?? 'UNKNOWN';
  const health = task.health ?? (task.port ? (task.external || task.status === 'RUNNING' ? 'listening' : 'pending') : 'n/a');
  const observedPort = task.port ?? task.servicePort;
  const port = observedPort ? `:${observedPort}` : '-';
  const image = task.image ?? task.shortId ?? '-';
  const duration =
    typeof task.startupDurationMs === 'number' && task.startupDurationMs >= 0
      ? `${task.startupDurationMs}ms`
      : '-';
  const cache = task.cacheStatus ?? '-';
  const err = task.lastError ? ` | Err: ${String(task.lastError).slice(0, 48)}` : '';
  return `Service=${name} | Status=${containerStatus} | Health=${health} | Port=${port} | Img=${image} | Start=${duration} | Cache=${cache}${err}`;
}
export function portIsListening(port) {
  return new Promise(resolvePort => {
    const socket = createConnection({
      host: '127.0.0.1',
      port,
    });

    let settled = false;

    const finish = available => {
      if (settled) return;

      settled = true;

      socket.destroy();

      resolvePort(available);
    };

    socket.setTimeout(500, () => finish(false));

    socket.once('connect', () => finish(true));

    socket.once('error', () => finish(false));
  });
}

// ============================================================
// DATABASE CHECKS
// ============================================================

const dockerDatabases = [
  ['catalog-db', 'greenplus_catalog'],
  ['shared-db', 'greenplus_demo'],
  ['enterprise-a-db', 'enterprise_a'],
  ['enterprise-b-db', 'enterprise_b'],
];

const canonicalDockerDatabases = [
  [
    'greenplus-three-tier-catalog-db-1',
    'greenplus_catalog',
  ],
  [
    'greenplus-three-tier-full-shared-db-1',
    'greenplus_full_shared',
  ],
  [
    'greenplus-three-tier-full-enterprise-a-db-1',
    'greenplus_full_enterprise_a',
  ],
  [
    'greenplus-three-tier-full-enterprise-b-db-1',
    'greenplus_full_enterprise_b',
  ],
];

function canonicalGatewayKey(root, env) {
  const configured =
    env.GREENPLUS_CANONICAL_GATEWAY_KEY ??
    env.CANONICAL_GATEWAY_KEY;

  if (configured !== undefined) {
    return /^[a-f0-9]{64}$/.test(configured)
      ? configured
      : null;
  }

  const file = resolve(
    root,
    'docker/three-tier/.env'
  );

  if (!existsSync(file)) {
    return null;
  }

  const key = parseEnv(
    readFileSync(file, 'utf8')
  ).CANONICAL_GATEWAY_KEY;

  return /^[a-f0-9]{64}$/.test(key ?? '')
    ? key
    : null;
}

export async function runDockerDatabaseCheck({
  root = process.cwd(),
  env = process.env,
  log = () => {},
  run = spawnSync,
  fetcher = fetch,
} = {}) {
  const canonical =
    env.GREENPLUS_DOCKER === 'true';

  const databases = canonical
    ? canonicalDockerDatabases
    : dockerDatabases;

  let passed = true;

  for (const [service, database] of databases) {
    const args = canonical
      ? [
          'exec',
          service,
          'pg_isready',
          '-U',
          'postgres',
          '-d',
          database,
        ]
      : [
          ...labArgs,
          'exec',
          '-T',
          service,
          'pg_isready',
          '-U',
          'postgres',
          '-d',
          database,
        ];

    const result = run('docker', args, {
      cwd: root,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 10000,
      windowsHide: true,
    });

    const ready =
      !result.error && result.status === 0;

    log(
      `${ready ? 'PASS' : 'FAIL'} ` +
      `Docker PostgreSQL ${service}/${database}`
    );

    passed = passed && ready;
  }

  let headers;

  let gateway =
    'http://127.0.0.1:4100/ready';

  if (canonical) {
    const key = canonicalGatewayKey(root, env);

    if (!key) {
      log(
        'FAIL canonical Docker gateway credentials unavailable'
      );

      return false;
    }

    gateway =
      'http://127.0.0.1:4200/ready';

    headers = {
      'x-greenplus-canonical-key': key,
    };
  }

  try {
    const response = await fetcher(gateway, {
      headers,
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
    });

    const payload = await response
      .json()
      .catch(() => null);

    const ready = canonical
      ? response.ok &&
        payload?.status === 'catalog-ready' &&
        payload?.scopes === 5 &&
        payload?.applicationParity === false
      : response.ok &&
        payload?.status === 'ready';

    log(
      `${ready ? 'PASS' : 'FAIL'} ` +
      'Docker PostgREST gateway readiness' +
      (ready ? '' : ` (HTTP ${response.status})`)
    );

    passed = passed && ready;
  } catch {
    log(
      'FAIL Docker PostgREST gateway readiness ' +
      '(unreachable or timed out)'
    );

    passed = false;
  }

  return passed;
}

export async function runSupabaseOnlineCheck({
  env = process.env,
  log = () => {},
  check = supabaseOnlineDatabaseReady,
} = {}) {
  const ready = await check(env);

  log(
    `${ready ? 'PASS' : 'FAIL'} ` +
    'Supabase Online database connection'
  );

  return ready;
}

// ============================================================
// PORTAL CONFIGURATION
// ============================================================

function webArgs(task, bin) {
  return [
    bin,
    'dev',
    '--webpack',
    '-p',
    String(task.port),

    '-H',
    '127.0.0.1',
  ];
}

function portalEnv(task, webEnv) {
  return {
    ...webEnv,

    GREENPLUS_ACCOUNT_ORIGIN:
      `http://localhost:${task.port}`,
  };
}

// ============================================================
// SINGLE PORTAL MODE
// ============================================================

export async function runSinglePortal({
  root,
  task,
  bin,
  webEnv,
  inspectPort = inspectPortalPort,
}) {
  const portState = await inspectPort(task.port, task.name, { provider: selectBackend(webEnv) });
  if (portState.status === 'EXISTING_PORTAL') {
    console.log(
      `[GreenPlus] Verified existing ${task.name} on http://localhost:${task.port} (${portState.detail}); keeping running server and not starting a duplicate.`,
    );
    return;
  }
  if (portState.status === 'COLLISION') {
    throw new Error(
      `Port ${task.port} is already occupied (${portState.detail}); expected ${task.name}. Stop the conflicting process before launching.`,
    );
  }

  console.log(
    `[GreenPlus] Starting ${task.name} ` +
    `on http://localhost:${task.port} ` +
    '(direct console)'
  );

  const child = spawn(
    process.execPath,
    webArgs(task, bin),
    {
      cwd: resolve(root, task.name),
      env: portalEnv(task, webEnv),
      stdio: 'inherit',
      windowsHide: true,
    }
  );

  let interrupted = false;

  const stop = () => {
    interrupted = true;

    try {
      child.kill('SIGINT');
    } catch {
      // Already stopped.
    }
  };

  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  try {
    const result = await new Promise(
      (resolveChild, reject) => {
        child.once('error', reject);

        child.once('close', (code, signal) => {
          resolveChild({ code, signal });
        });
      }
    );

    if (!interrupted) {
      console.error(
        `[GreenPlus] ${task.name} exited unexpectedly ` +
        `(code=${result.code ?? 'none'}, ` +
        `signal=${result.signal ?? 'none'}). ` +
        'See Next.js output above.'
      );

      process.exitCode = result.code || 1;
    }
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

// ============================================================
// FULL WORKSPACE
// ============================================================

export function serviceArgs(task) {
  if (task.service === 'ai-assist') {
    return aiArgs;
  }

  if (task.service === 'canonical-gateway') {
    return canonicalArgs;
  }

  if (task.service === 'gateway') {
    return labArgs;
  }

  return extrasArgs;
}

export function buildServiceRestartCommand(task) {
  if (!task?.service) {
    throw new Error(`Task ${task?.name ?? 'unknown'} has no Docker service to restart.`);
  }
  return ['docker', ...serviceArgs(task), 'restart', task.service];
}

export function restartDockerService(
  task,
  { root = process.cwd(), env = process.env, run = spawnSync, onLine = () => {} } = {},
) {
  const [command, ...args] = buildServiceRestartCommand(task);
  const result = run(command, args, {
    cwd: root,
    env: env ?? process.env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    timeout: 90000,
  });

  for (const output of [result.stdout, result.stderr]) {
    if (!output) continue;
    for (const message of output.split(/\r?\n/)) {
      if (message) onLine(message);
    }
  }

  if (result.error || result.status !== 0) {
    throw new Error(`Could not restart Docker service ${task.service}.`);
  }
}

export async function runWorkspace({
  root,
  withAI = true,
  withLab = true,
  withExtras = withLab,
  includeWeb = true,
  portal = null,
  webEnv = process.env,
  streamLogs = false,
  canonical = false,
  serviceSnapshots = {},
  cacheReport = null,
} = {}) {
  const serviceTelemetry = task => {
    if (task.port) {
      const nextInfo = cacheReport?.next?.[task.name];
      const depsInfo = cacheReport?.deps;
      const cacheParts = [
        nextInfo ? `.next=${nextInfo.status}` : null,
        depsInfo ? `deps=${depsInfo.status}` : null,
      ].filter(Boolean);
      return {
        containerStatus: 'LOCAL_PORTAL',
        health: 'starting',
        image: 'next-dev',
        startupDurationMs: null,
        cacheStatus: cacheParts.length ? cacheParts.join(', ') : null,
        lastError: null,
      };
    }
    const snap = task.service ? serviceSnapshots?.[task.service] : null;
    if (snap) {
      return {
        containerStatus: snap.status ?? 'UNKNOWN',
        health: snap.health ?? 'none',
        servicePort: snap.port ?? null,
        image: snap.imageName ?? snap.shortId ?? null,
        shortId: snap.shortId ?? null,
        startupDurationMs: typeof snap.startupDurationMs === 'number' ? snap.startupDurationMs : null,
        cacheStatus: snap.cacheStatus ?? (snap.action === 'reused' ? 'CONTAINER_REUSED' : snap.action === 'resumed' ? 'CONTAINER_RESUMED' : null),
        lastError: snap.lastError ?? snap.error ?? snap.reason ?? null,
      };
    }
    return {
      containerStatus: task.check ? 'CHECK' : task.worker ? 'WORKER' : 'SERVICE',
      health: 'n/a',
      image: null,
      startupDurationMs: null,
      cacheStatus: null,
      lastError: null,
    };
  };

  const directSinglePortal = Boolean(
    includeWeb &&
    portal &&
    !withLab &&
    !withAI
  );
  const tasks = workspaceTasks(withAI, withLab, {
    includeWeb,
    withExtras,
    includeDockerCheck: withLab,
    includeSupabaseCheck: !directSinglePortal,
    canonical,
  })
    .filter(
      task =>
        !task.port ||
        !portal ||
        task.name === `web-${portal}`
    )
    .map(task => ({
      ...task,
      ...serviceTelemetry(task),

      logs: [],
      children: [],

      status: task.check ? 'READY' : 'STARTING',

      external: false,

      // Each tab has its own scrolling state.
      offset: 0,
      follow: true,
      dirty: true,
      wrapped: [],
      wrappedWidth: 0,

      totalLines: 0,
      droppedLines: 0,
    }));

  if (!tasks.length) {
    return;
  }

  const env =
    withLab && withExtras
      ? localServiceEnv({ create: false })
      : webEnv;

  const webBins = new Map(
    tasks
      .filter(task => task.port)
      .map(task => [
        task.name,

        createRequire(
          resolve(root, task.name, 'package.json')
        ).resolve('next/dist/bin/next'),
      ])
  );

  if (tasks.length === 1 && tasks[0].port) {
    await runSinglePortal({
      root,
      task: tasks[0],
      bin: webBins.get(tasks[0].name),
      webEnv,
    });

    return;
  }

  const tty = Boolean(
    !streamLogs &&
    process.stdin.isTTY &&
    process.stdout.isTTY &&
    process.stdin.setRawMode
  );

  // ==========================================================
  // PERSISTENT LOG FILES
  // ==========================================================

  const sessionId =
    new Date()
      .toISOString()
      .replace(/[:.]/g, '-') +
    `-${process.pid}`;

  const logDir = resolve(
    root,
    'logs',
    'workspace',
    sessionId
  );

  const combinedErrorFile = resolve(
    logDir,
    'combined-errors.log'
  );

  const redact = createRedactor(
    process.env,
    webEnv,
    env
  );

  let persistentLogging = false;

  try {
    mkdirSync(logDir, {
      recursive: true,
    });

    persistentLogging = true;
  } catch (error) {
    console.warn(
      '[GreenPlus] Could not create workspace log directory:',
      error.message
    );
  }

  function persistLine(task, text) {
    if (!persistentLogging) return;

    const level = logLevel(text);

    const entry =
      `[${new Date().toISOString()}] ` +
      `[${level}] ${text}\n`;

    try {
      appendFileSync(
        resolve(logDir, `${task.name}.log`),
        entry,
        'utf8'
      );

      if (level === 'ERROR' || level === 'WARN') {
        appendFileSync(
          combinedErrorFile,

          `[${task.name}] ${entry}`,

          'utf8'
        );
      }
    } catch {
      // Logging failure must not terminate the services.
      persistentLogging = false;
    }
  }

  // ==========================================================
  // WORKSPACE STATE
  // ==========================================================

  let selected = 0;
  let stopping = false;
  let closed = false;
  let starting = true;

  let timer;
  let finish;

  let lastFrame = '';

 let clipboardNotice = '';
 let clipboardNoticeUntil = 0;

  let searchMode = false;
  let searchInput = '';
  let searchQuery = '';

  let inputStream;
  let mouseBuffer = '';

  const unexpected = [];

  const completion = new Promise(resolveCompletion => {
    finish = resolveCompletion;
  });

  // ==========================================================
  // LOG BUFFER
  // ==========================================================

  function line(task, message) {
    const fullText = redact(
      stripVTControlCharacters(String(message))
        .replace(
          /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g,
          ''
        )
    );

    if (!fullText) return;

    // Save the complete sanitized line before UI truncation.
    persistLine(task, fullText);

    const text = safeLogLine(fullText);

    if (
      task.worker &&
      text.startsWith(
        '[worker] Another worker holds the lease'
      )
    ) {
      task.status = 'STANDBY';
    } else if (
      task.worker &&
      text.startsWith(
        '[worker] Catalog worker lease acquired'
      )
    ) {
      task.status = 'RUNNING';
    }

    if (logLevel(text) === 'ERROR') {
      task.lastError = text.slice(0, 120);
    }

    const readyMatch = text.match(/Ready in\s+([0-9.]+)(ms|s)/i);
    if (readyMatch) {
      const value = Number(readyMatch[1]);
      if (Number.isFinite(value)) {
        task.startupDurationMs = readyMatch[2].toLowerCase() === 's' ? Math.round(value * 1000) : Math.round(value);
        task.health = 'healthy';
        if (task.status === 'RUNNING' || task.status === 'STARTING') {
          task.containerStatus = 'READY';
        }
      }
    }

    task.logs.push(text);
    task.totalLines++;

    if (task.logs.length > MAX_LOG_LINES) {
      task.logs.shift();

      task.droppedLines++;

      if (!task.follow) {
        task.offset = Math.max(
          0,
          task.offset - 1
        );
      }
    }

    task.dirty = true;

    if (!tty) {
      console.log(
        `[${task.name}] ${text}`
      );
    }
  }

  // ==========================================================
  // DYNAMIC FULL-SCREEN VIEWPORT
  // ==========================================================

  function dimensions() {
    const width = Math.max(
      2,
      process.stdout.columns || 80
    );

    const height = Math.max(
      4,
      process.stdout.rows || 24
    );

    const contentWidth = Math.max(
      1,
      width - 2
    );

    const tabs = formatTabRows(
      tasks,
      selected,
      width
    );

    const rows = Math.max(
      1,
      height - tabs.length - 7
    );

    return {
      width,
      height,
      contentWidth,
      rows,
      tabs,
    };
  }

  function getWrapped(task, width) {
    if (
      !task.dirty &&
      task.wrappedWidth === width
    ) {
      return task.wrapped;
    }

    const result = [];

    for (const log of task.logs) {
      const text = safeLogLine(log);

      if (!text.length) {
        result.push('');
        continue;
      }

      for (
        let index = 0;
        index < text.length;
        index += width
      ) {
        result.push(
          text.slice(index, index + width)
        );
      }
    }

    task.wrapped = result;
    task.wrappedWidth = width;
    task.dirty = false;

    return result;
  }

  function clampOffset(task, rows, length) {
    const maxOffset = Math.max(
      0,
      length - rows
    );

    if (task.follow) {
      task.offset = maxOffset;
    } else {
      task.offset = Math.max(
        0,
        Math.min(task.offset, maxOffset)
      );
    }

    return maxOffset;
  }

  // ==========================================================
  // SCROLLING
  // ==========================================================

  function scrollBy(amount) {
    const active = tasks[selected];

    const {
      rows,
      contentWidth,
    } = dimensions();

    const logs = getWrapped(
      active,
      contentWidth
    );

    const maxOffset = clampOffset(
      active,
      rows,
      logs.length
    );

    active.follow = false;

    active.offset = Math.max(
      0,
      Math.min(
        maxOffset,
        active.offset + amount
      )
    );

    if (active.offset >= maxOffset) {
      active.follow = true;
    }

    render();
  }

  function scrollHome() {
    const active = tasks[selected];

    active.follow = false;
    active.offset = 0;

    render();
  }

  function scrollEnd() {
    const active = tasks[selected];

    active.follow = true;

    render();
  }

  function switchTab(amount) {
    selected =
      (selected + amount + tasks.length) %
      tasks.length;

    render();
  }

  function toggleFollow() {
    const active = tasks[selected];

    active.follow = !active.follow;

    render();
  }

  // ==========================================================
  // LOG SEARCH
  // ==========================================================

  function findMatch(direction = 1) {
    if (!searchQuery) return;

    const active = tasks[selected];

    const {
      rows,
      contentWidth,
    } = dimensions();

    const logs = getWrapped(
      active,
      contentWidth
    );

    if (!logs.length) return;

    clampOffset(
      active,
      rows,
      logs.length
    );

    const query =
      searchQuery.toLowerCase();

    let index =
      active.offset + direction;

    for (
      let count = 0;
      count < logs.length;
      count++
    ) {
      index =
        (index + logs.length) %
        logs.length;

      if (
        logs[index]
          .toLowerCase()
          .includes(query)
      ) {
        active.follow = false;

        active.offset = Math.min(
          index,

          Math.max(
            0,
            logs.length - rows
          )
        );

        render();

        return;
      }

      index += direction;
    }
  }

  // ==========================================================
  // RENDER
  // ==========================================================

  function render() {
    if (!tty || closed) return;

    const {
      width,
      height,
      contentWidth,
      rows,
      tabs,
    } = dimensions();

    const active = tasks[selected];

    const logs = getWrapped(
      active,
      contentWidth
    );

    clampOffset(
      active,
      rows,
      logs.length
    );

    const body = logs.slice(
      active.offset,
      active.offset + rows
    );

    const heading =
      `${active.label ?? active.name}` +
      `${active.port ? ` :${active.port}` : ''}` +
      ` [${active.status}]` +
      ` | ${active.follow ? 'LIVE' : 'SCROLLING'}`;

    const telemetry = formatTaskTelemetry(active);

    const position =
      logs.length === 0
        ? 'No logs yet'
        : `Rows ${active.offset + 1}-` +
          `${Math.min(
            active.offset + rows,
            logs.length
          )} of ${logs.length}`;

    const mode =
      webEnv.GREENPLUS_DOCKER === 'true'
        ? 'DOCKER MULTITENANCY'
        : 'SUPABASE ONLINE';

    const title =
      `GreenPlus Development Workspace | ${mode}`;

    const help =
      'Left/Right/Tab: tabs | Up/Down/Wheel: scroll | ' +
      'PgUp/PgDn | Home/End | F: follow';

    const help2 =
  '1-0: Tabs | R: Restart | /: Search | ' +
  'C: Copy | Shift+C: Full | V: Visible | E: Errors';

    const status =
      `${position} | ` +
      `${active.logs.length} retained lines` +
      (
        active.droppedLines
          ? ` | ${active.droppedLines} archived`
          : ''
      );

    const footer = searchMode
      ? `Search: /${searchInput}_ (Enter to find, Esc to cancel)`
      : clipboardNotice && Date.now() < clipboardNoticeUntil
        ? clipboardNotice
        : searchQuery
          ? `${status} | Search: "${searchQuery}" (N/Shift+N next/prev, Esc clear)`
          : status;

    const truncate = text =>
      String(text).slice(
        0,
        Math.max(1, width - 1)
      );

    const output = [
      ANSI.bold +
        ANSI.cyan +
        truncate(title) +
        ANSI.reset,

      ...tabs.map(tab => {
        const text = truncate(tab);

        return text.replace(
          />\[[^\]]+\]/g,
          match =>
            ANSI.selected +
            match +
            ANSI.reset
        );
      }),

      ANSI.gray +
        truncate(help) +
        ANSI.reset,

      ANSI.gray +
        truncate(help2) +
        ANSI.reset,

      ANSI.bold +
        truncate(heading) +
        ANSI.reset,

      ANSI.cyan +
        truncate(telemetry) +
        ANSI.reset,
    ];

    for (const text of body) {
      const display = truncate(text);

      if (
        searchQuery &&
        display
          .toLowerCase()
          .includes(searchQuery.toLowerCase())
      ) {
        output.push(
          ANSI.yellow +
          display +
          ANSI.reset
        );
      } else {
        output.push(
          colorLog(display)
        );
      }
    }

    while (
      output.length <
      height - 1
    ) {
      output.push('');
    }

    output.push(
      ANSI.gray +
      truncate(footer) +
      ANSI.reset
    );

    const frame = output
      .slice(0, height)
      .join('\r\n');

    if (frame !== lastFrame) {
      lastFrame = frame;

      process.stdout.write(
        ANSI.home +
        ANSI.clear +
        frame
      );
    }
  }

  // ==========================================================
  // MOUSE WHEEL SUPPORT
  // ==========================================================

  function handleMouse(button) {
    const code = Number(button);

    // Ignore clicks and mouse movement.
    // Wheel up/down are represented by 64/65,
    // optionally with modifier bits.

    if ((code & 64) === 0) {
      return;
    }

    const direction = code & 3;

    if (direction === 0) {
      // Mouse wheel UP: scroll older logs.
      scrollBy(-3);
    } else if (direction === 1) {
      // Mouse wheel DOWN: scroll newer logs.
      scrollBy(3);
    }
  }

  function handleInput(chunk) {
    mouseBuffer += chunk.toString('utf8');

    while (mouseBuffer.length) {
      const marker =
        mouseBuffer.indexOf('\x1b[<');

      if (marker === -1) {
        // Preserve partial mouse sequence prefixes.
        let retained = 0;

        for (
          let size = Math.min(
            2,
            mouseBuffer.length
          );
          size > 0;
          size--
        ) {
          if (
            '\x1b[<'.startsWith(
              mouseBuffer.slice(-size)
            )
          ) {
            retained = size;
            break;
          }
        }

        const keyboardData = mouseBuffer.slice(
          0,
          mouseBuffer.length - retained
        );

        if (keyboardData) {
          inputStream.write(keyboardData);
        }

        mouseBuffer = retained
          ? mouseBuffer.slice(-retained)
          : '';

        return;
      }

      if (marker > 0) {
        inputStream.write(
          mouseBuffer.slice(0, marker)
        );

        mouseBuffer =
          mouseBuffer.slice(marker);
      }

      const match = mouseBuffer.match(
        /^\x1b\[<(\d+);(\d+);(\d+)([Mm])/
      );

      if (!match) {
        if (
          /^\x1b\[<[\d;]*$/.test(
            mouseBuffer
          )
        ) {
          // Wait for the remainder of the mouse event.
          return;
        }

        inputStream.write(mouseBuffer[0]);

        mouseBuffer =
          mouseBuffer.slice(1);

        continue;
      }

      // Consume the mouse sequence rather than forwarding
      // it to the keyboard handler.
      handleMouse(match[1]);

      mouseBuffer = mouseBuffer.slice(
        match[0].length
      );
    }
  }

  // ==========================================================
  // KEYBOARD CONTROLS
  // ==========================================================

  function copyToClipboard(text) {
  try {
    const result = spawnSync(
      'clip.exe',
      [],
      {
        input: Buffer.from(
          '\uFEFF' + text.replace(/\r?\n/g, '\r\n'),
          'utf16le'
        ),
        stdio: ['pipe', 'ignore', 'pipe'],
        windowsHide: true,
        timeout: 10000,
      }
    );

    return !result.error && result.status === 0;
  } catch {
    return false;
  }
}

function copyTabLogs(mode = 'all') {
  const active = tasks[selected];

  let text = '';
  let description = '';

  switch (mode) {
    case 'full': {
      const file = resolve(
        logDir,
        `${active.name}.log`
      );

      if (existsSync(file)) {
        try {
          text = readFileSync(file, 'utf8');
          description = 'complete saved log';
        } catch {
          text = active.logs.join('\n');
          description = 'retained logs';
        }
      } else {
        text = active.logs.join('\n');
        description = 'retained logs';
      }

      break;
    }

    case 'visible': {
      const { rows, contentWidth } = dimensions();

      const logs = getWrapped(
        active,
        contentWidth
      );

      clampOffset(
        active,
        rows,
        logs.length
      );

      text = logs.slice(
        active.offset,
        active.offset + rows
      ).join('\n');

      description = 'visible logs';

      break;
    }

    case 'errors': {
      text = active.logs.filter(message => {
        const level = logLevel(message);

        return level === 'ERROR' ||
               level === 'WARN';
      }).join('\n');

      description = 'errors and warnings';

      break;
    }

    default: {
      text = active.logs.join('\n');
      description = 'retained logs';

      break;
    }
  }

  if (!text.trim()) {
    clipboardNotice = 'No matching logs to copy.';
  } else if (copyToClipboard(text)) {
    const count = text.split(/\r?\n/).length;

    clipboardNotice =
      `Copied ${count} lines of ${description} ` +
      `from ${active.name} to clipboard.`;
  } else {
    clipboardNotice =
      'Clipboard copy failed. Check clip.exe.';
  }

  clipboardNoticeUntil = Date.now() + 4000;

  render();
}

  function key(str, k = {}) {
    if (k.ctrl && k.name === 'c') {
      stop();
      return;
    }

    if (stopping) return;

    const active = tasks[selected];

    // Search input mode.
    if (searchMode) {
      if (k.name === 'escape') {
        searchMode = false;
        searchInput = '';
      } else if (k.name === 'return') {
        searchQuery = searchInput.trim();
        searchMode = false;
        findMatch(1);
      } else if (k.name === 'backspace') {
        searchInput =
          searchInput.slice(0, -1);
      } else if (
        str &&
        !k.ctrl &&
        !k.meta &&
        !/[\x00-\x1f\x7f]/.test(str)
      ) {
        searchInput += str;
      }

      render();

      return;
    }

    const {
      rows,
    } = dimensions();

    // ONLY horizontal arrows and Tab switch tabs.
    if (
      k.name === 'left' ||
      (k.name === 'tab' && k.shift)
    ) {
      switchTab(-1);

      return;
    }

    if (
      k.name === 'right' ||
      k.name === 'tab'
    ) {
      switchTab(1);

      return;
    }

    // Vertical arrows NEVER switch tabs.
    if (k.name === 'up') {
      scrollBy(-1);

      return;
    }

    if (k.name === 'down') {
      scrollBy(1);

      return;
    }

    if (k.name === 'pageup') {
      scrollBy(-rows);

      return;
    }

    if (k.name === 'pagedown') {
      scrollBy(rows);

      return;
    }

    if (k.name === 'home') {
      scrollHome();

      return;
    }

    if (k.name === 'end') {
      scrollEnd();

      return;
    }

    if ((str ?? '').toLowerCase() === 'f') {
      toggleFollow();

      return;
    }

    // Copy complete saved log.
if (str === 'C' || (k.name === 'c' && k.shift)) {
  copyTabLogs('full');
  return;
}

// Copy all retained logs.
if (str === 'c' && !k.ctrl && !k.meta) {
  copyTabLogs('all');
  return;
}

// Copy currently visible logs.
if ((str ?? '').toLowerCase() === 'v') {
  copyTabLogs('visible');
  return;
}

// Copy errors and warnings only.
if ((str ?? '').toLowerCase() === 'e') {
  copyTabLogs('errors');
  return;
}

    if (str === '/') {
      searchMode = true;
      searchInput = '';

      render();

      return;
    }

    if ((str ?? '').toLowerCase() === 'n') {
      findMatch(k.shift ? -1 : 1);

      return;
    }

    if ((str ?? '').toLowerCase() === 'r') {
      if (active.check) {
        runCheck(active);
      } else {
        restartSelected();
      }

      render();

      return;
    }

    if (k.name === 'return') {
      runCheck(active);

      return;
    }

    if (k.name === 'escape') {
      searchQuery = '';

      render();

      return;
    }

    if (/^[0-9]$/.test(str ?? '')) {
      const index =
        str === '0'
          ? 9
          : Number(str) - 1;

      if (index < tasks.length) {
        selected = index;

        render();
      }
    }
  }

  // ==========================================================
  // TERMINAL CLEANUP
  // ==========================================================

  function restoreTerminal() {
    if (!tty) return;

    process.stdin.off(
      'data',
      handleInput
    );

    process.stdout.off(
      'resize',
      render
    );

    if (inputStream) {
      inputStream.off(
        'keypress',
        key
      );

      inputStream.destroy();
    }

    try {
      process.stdin.setRawMode(false);
    } catch {
      // Terminal may already be closed.
    }

    process.stdin.pause();

    process.stdout.write(
      ANSI.disableMouse +
      ANSI.reset +
      ANSI.showCursor +
      ANSI.leaveScreen
    );
  }

  // ==========================================================
  // PROCESS LIFECYCLE
  // ==========================================================

  function done() {
    if (starting || closed) {
      return;
    }

    const finished = tasks.every(
      task =>
        !task.restarting &&
        (
          (
            (task.external || task.check) &&
            !stopping
          ) ||
          task.children.every(
            child => child.finished
          )
        )
    );

    if (!finished) return;

    closed = true;

    clearInterval(timer);

    restoreTerminal();

    for (const signal of [
      'SIGINT',
      'SIGTERM',
    ]) {
      process.off(signal, stop);
    }

    for (const {
      task,
      code,
      signal,
    } of unexpected) {
      console.error(
        `[GreenPlus] ${task.name} exited unexpectedly ` +
        `(code=${code ?? 'none'}, ` +
        `signal=${signal ?? 'none'}).`
      );

      if (tty) {
        for (const message of task.logs.slice(-20)) {
          console.error(
            `[${task.name}] ${message}`
          );
        }
      }
    }

    console.log(
      `[GreenPlus] Workspace logs: ${logDir}`
    );

    finish();
  }

  function terminate(record) {
    if (record.finished) return;

    if (record.worker) {
      workerStop(record.child);

      return;
    }

    const pid = record.child.pid;

    if (!pid) return;

    if (process.platform === 'win32') {
      const result = spawnSync(
        'taskkill.exe',
        [
          '/PID',
          String(pid),
          '/T',
          '/F',
        ],
        {
          stdio: 'ignore',
          windowsHide: true,
          timeout: 10000,
        }
      );

      if (
        result.status !== 0 &&
        !record.finished
      ) {
        record.child.kill();
      }
    } else {
      try {
        process.kill(-pid, 'SIGTERM');
      } catch {
        record.child.kill('SIGTERM');
      }
    }
  }

  function stop() {
    if (stopping) return;

    stopping = true;

    for (const task of tasks) {
      task.follow = true;

      if (
        task.children.some(
          record =>
            record.worker &&
            !record.finished
        )
      ) {
        line(
          task,
          'Stopping worker safely after current operation; ' +
          'Docker containers are kept.'
        );
      }

      for (const record of task.children) {
        terminate(record);
      }
    }

    render();

    done();
  }

  // ==========================================================
  // RUN CONNECTION CHECK
  // ==========================================================

  async function runCheck(task) {
    if (
      !task.check ||
      task.checking ||
      stopping
    ) {
      return;
    }

    task.checking = true;
    task.status = 'CHECKING';

    // Keep previous output rather than clearing history.
    task.follow = true;

    line(
      task,
      '========================================'
    );

    line(
      task,
      'Running read-only connection check...'
    );

    render();

    try {
      const passed =
        task.check === 'docker-db'
          ? await runDockerDatabaseCheck({
              root,

              env: {
                ...env,
                ...webEnv,
              },

              log: message =>
                line(task, message),
            })
          : await runSupabaseOnlineCheck({
              env: webEnv,

              log: message =>
                line(task, message),
            });

      task.status =
        passed ? 'PASS' : 'FAILED';
    } catch (error) {
      line(
        task,
        'FAIL Connection check could not complete: ' +
        error.message
      );

      task.status = 'FAILED';
    } finally {
      task.checking = false;

      render();
    }
  }

  // ==========================================================
  // ATTACH CHILD PROCESSES
  // ==========================================================

  function attach(
    task,
    child,
    {
      worker = false,
      prefix = '',
    } = {}
  ) {
    const record = {
      child,
      worker,
      finished: false,
    };

    task.children.push(record);
    task.status = 'RUNNING';

    for (const stream of [
      child.stdout,
      child.stderr,
    ]) {
      let pending = '';

      stream?.setEncoding('utf8');

      stream?.on('data', chunk => {
        pending += chunk;

        const parts = pending.split(
          /\r?\n|\r/
        );

        pending = parts.pop() ?? '';

        for (const part of parts) {
          line(
            task,
            prefix + part
          );
        }

        if (pending.length > 8000) {
          line(
            task,
            prefix + pending
          );

          pending = '';
        }
      });

      stream?.on('end', () => {
        if (pending) {
          line(
            task,
            prefix + pending
          );
        }
      });
    }

    child.on('error', error => {
      line(
        task,
        prefix +
        'Process could not be started: ' +
        error.message
      );

      task.status = 'ERROR';

      process.exitCode = 1;
    });

    child.on('close', (code, signal) => {
      record.finished = true;

      if (record.expectedStop) {
        if (
          task.restarting &&
          task.children.every(
            item => item.finished
          )
        ) {
          void finishRestart(task);
        }

        done();

        return;
      }

      if (!stopping) {
        line(
          task,
          `${prefix}Process ended ` +
          `(${code ?? signal ?? 'unknown'}). ` +
          'Other tasks stay running.'
        );

        task.status =
          code === 0
            ? 'STOPPED'
            : 'ERROR';

        unexpected.push({
          task,
          code,
          signal,
        });

        process.exitCode =
          code || 1;
      } else if (
        task.children.every(
          item => item.finished
        )
      ) {
        task.status = 'STOPPED';
      }

      done();
    });
  }

  function spawnTask(
    task,
    command,
    args,
    cwd,
    childEnv,
    prefix = ''
  ) {
    const child = spawn(command, args, {
      cwd,
      env: childEnv,

      stdio: [
        'ignore',
        'pipe',
        'pipe',
      ],

      windowsHide: true,

      detached:
        process.platform !== 'win32',
    });

    attach(task, child, {
      prefix,
    });
  }

  // ==========================================================
  // DOCKER SERVICE HELPERS
  // ==========================================================

  function restartContainer(task) {
    restartDockerService(task, {
      root,
      env,
      onLine: message => line(task, message),
    });
  }

  // ==========================================================
  // LAUNCH TASK
  // ==========================================================

  async function launchTask(task) {
    if (stopping) return;

    task.children = [];

    task.status = 'STARTING';

    if (task.check) {
      task.status = 'READY';

      line(
        task,
        'Press Enter to run this read-only check.'
      );

      return;
    }

    if (task.port) {
      const portState = await inspectPortalPort(task.port, task.name, { provider: selectBackend(webEnv) });
      if (portState.status === 'EXISTING_PORTAL') {
        task.external = true;
        task.status = portState.ready ? 'EXTERNAL' : 'STARTING';
        task.containerStatus = 'EXTERNAL';
        task.health = portState.ready ? 'healthy' : 'starting';
        task.cacheStatus = task.cacheStatus || 'PORTAL_REUSED';

        line(
          task,
          `Verified existing ${task.name} on port ${task.port} (${portState.detail}); keeping the existing server and not starting a duplicate.`,
        );

        return;
      }

      if (portState.status === 'COLLISION') {
        task.external = false;
        task.status = 'ERROR';
        task.containerStatus = 'COLLISION';
        task.health = 'unhealthy';
        task.lastError = portState.detail;

        line(
          task,
          `Port ${task.port} collision for ${task.name}: ${portState.detail}.`,
        );

        throw new Error(
          `Port ${task.port} is already occupied (${portState.detail}); expected ${task.name}.`,
        );
      }

      if (stopping) return;

      task.external = false;

      spawnTask(
        task,
        process.execPath,

        webBins.get(task.name)
          ? webArgs(task, webBins.get(task.name))
          : [],

        resolve(root, task.name),

        portalEnv(task, webEnv)
      );

      return;
    }

    task.external = false;

    if (task.worker) {
      attach(
        task,

        fork(
          resolve(
            root,
            'scripts/docker-tenant-worker.mjs'
          ),

          [],

          {
            cwd: root,

            stdio: [
              'ignore',
              'pipe',
              'pipe',
              'ipc',
            ],

            windowsHide: true,

            detached:
              process.platform !== 'win32',
          }
        ),

        {
          worker: true,
          prefix: '[worker] ',
        }
      );

      return;
    }

    const snap = task.service ? serviceSnapshots?.[task.service] : null;
    if (snap) {
      line(
        task,
        `[${snap.action || 'inspect'}] ${snap.service} (${snap.shortId ?? 'no-id'}) status=${snap.status} health=${snap.health} duration=${snap.startupDurationMs ?? 0}ms${snap.cacheStatus ? ` cache=${snap.cacheStatus}` : ''}`,
      );
      if (snap.reason) line(task, `[detail] ${snap.reason}`);
    }

    const args = serviceArgs(task);

    // Previously only the last 20 Docker lines were loaded.
    // Load a much larger history and continue following.

    spawnTask(
      task,

      'docker',

      [
        ...args,
        'logs',
        '--follow',
        '--tail',
        tty ? DOCKER_LOG_TAIL : '20',
        task.service,
      ],

      root,

      env
    );
  }

  // ==========================================================
  // RESTART TASK
  // ==========================================================

  async function finishRestart(task) {
    const after =
      task.restartAfterStop;

    task.children = [];

    task.restartAfterStop = null;

    try {
      if (!stopping && after) {
        await after();
      }
    } catch (error) {
      task.status = 'ERROR';

      line(
        task,
        `Restart failed: ${error.message}`
      );

      process.exitCode = 1;
    } finally {
      task.restarting = false;

      render();

      done();
    }
  }

  function restartSelected() {
    const task = tasks[selected];

    if (
      !task ||
      task.restarting ||
      stopping
    ) {
      return;
    }

    if (task.check) {
      runCheck(task);

      return;
    }

    if (task.external) {
      line(
        task,
        'This server belongs to another process; ' +
        'stop it outside this workspace before restarting.'
      );

      return;
    }

    task.restarting = true;
    task.status = 'RESTARTING';
    task.follow = true;

    line(
      task,
      'Restart requested; other tasks keep running.'
    );

    task.restartAfterStop = async () => {
      if (task.service) {
        restartContainer(task);
      }

      await launchTask(task);
    };

    if (
      task.children.every(
        record => record.finished
      )
    ) {
      void finishRestart(task);

      return;
    }

    for (const record of task.children) {
      record.expectedStop = true;

      terminate(record);
    }
  }

  // ==========================================================
  // INITIALIZE WORKSPACE
  // ==========================================================

  for (const signal of [
    'SIGINT',
    'SIGTERM',
  ]) {
    process.on(signal, stop);
  }

  try {
    if (tty) {
      process.stdout.write(
        ANSI.enterScreen +
        ANSI.hideCursor +
        ANSI.enableMouse +
        ANSI.clear +
        ANSI.home
      );

      inputStream = new InputStream();

      emitKeypressEvents(inputStream);

      inputStream.on(
        'keypress',
        key
      );

      process.stdin.setRawMode(true);

      process.stdin.on(
        'data',
        handleInput
      );

      process.stdin.resume();

      process.stdout.on(
        'resize',
        render
      );

      timer = setInterval(
        render,
        150
      );
    }

    for (const task of tasks) {
      if (stopping) break;

      await launchTask(task);
    }
  } catch (error) {
    process.exitCode = 1;

    console.error(
      '[GreenPlus] Workspace start failed:',
      redact(error.message)
    );

    stop();
  }

  starting = false;

  done();

  render();

  try {
    await completion;
  } finally {
    clearInterval(timer);

    if (!closed) {
      restoreTerminal();
    }
  }
}

