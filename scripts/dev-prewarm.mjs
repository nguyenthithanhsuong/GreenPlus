import { readRootEnv } from './lib/root-env.mjs';
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, renameSync, rmSync } from "node:fs";
import { access, readdir } from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";
import { performance } from "node:perf_hooks";
import { hasCompilerCache } from "./dev-cache.mjs";

const DEFAULT_ROOT = resolve(import.meta.dirname, "..");

export const PREWARM_MANIFEST_REL = ".greenplus/cache/dev-prewarm-manifest.json";

const CONCURRENCY = 1;
const REQUEST_TIMEOUT = 120_000;
const READY_TIMEOUT = 180_000;

export const PORTALS = [
  {
    name: "Admin",
    key: "admin",
    directory: "web-admin",
    port: 3000,
  },
  {
    name: "Manager/Employee",
    key: "manager",
    directory: "web-manager",
    port: 3001,
  },
  {
    name: "Shipper",
    key: "shipper",
    directory: "web-shipper",
    port: 3002,
  },
  {
    name: "Client",
    key: "client",
    directory: "web-client",
    port: 3003,
  },
];

const CORE_PATTERN =
  /^\/$|login|dashboard|settings|stores|products|categories|inventory|batches|orders|deliveries|cart|profile|reports|green.?creator|chatbot|\/ai(?:\/|$)/i;

const UNSAFE_PATTERN =
  /(?:^|\/)(logout|signout|sign-out|callback|delete|remove|reset|confirm|verify|payment|checkout|provision|unsubscribe)(?:\/|$)/i;

const IGNORED_DIRS = new Set([
  "node_modules",
  ".next",
  ".turbo",
  ".git",
  ".greenplus",
  "logs",
  "artifacts",
  "playwright-report",
  "test-results",
  "tests",
]);

const delay = (ms) => new Promise((resolveDelay) => setTimeout(resolveDelay, ms));

export function parsePrewarmArgs(argv = process.argv.slice(2)) {
  let all = false;
  let force = false;
  let portal = null;

  for (const arg of argv) {
    if (arg === "--all") {
      all = true;
      continue;
    }
    if (arg === "--force") {
      force = true;
      continue;
    }
    const match = String(arg).match(/^--portal=(admin|manager|shipper|client)$/);
    if (match) {
      portal = match[1];
      continue;
    }
    throw new Error(`Unsupported prewarm argument: ${arg}`);
  }

  return { all, force, portal };
}

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function walk(directory) {
  const results = [];
  const entries = await readdir(directory, { withFileTypes: true });

  for (const entry of entries) {
    if (
      entry.name.startsWith(".") ||
      entry.name.startsWith("_") ||
      entry.name.startsWith("@") ||
      entry.name === "node_modules"
    ) {
      continue;
    }

    const fullPath = resolve(directory, entry.name);

    if (entry.isDirectory()) {
      results.push(...(await walk(fullPath)));
    } else if (/^page\.(tsx|ts|jsx|js|mdx)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }

  return results;
}

function fileToRoute(appDirectory, file) {
  const segments = relative(appDirectory, file).split(sep).slice(0, -1);

  // Dynamic routes need real entity IDs.
  if (segments.some((part) => part.includes("["))) {
    return null;
  }

  // Skip intercepted routes.
  if (segments.some((part) => /^\(\.\)|^\(\.\.\)|^\(\.\.\.\)/.test(part))) {
    return null;
  }

  // Next.js route groups are not URL segments.
  const routeSegments = segments.filter((part) => !/^\([^)]*\)$/.test(part));

  return "/" + routeSegments.join("/");
}

export async function discoverRoutes(portal, { rootDir = DEFAULT_ROOT, all = false } = {}) {
  const candidates = [
    resolve(rootDir, portal.directory, "src/app"),
    resolve(rootDir, portal.directory, "app"),
  ];

  let appDirectory;
  for (const candidate of candidates) {
    if (await exists(candidate)) {
      appDirectory = candidate;
      break;
    }
  }

  if (!appDirectory) {
    return { appDirectory: null, routes: [], routeFiles: {} };
  }

  const files = await walk(appDirectory);
  const routeFiles = {};

  for (const file of files) {
    const route = fileToRoute(appDirectory, file);
    if (!route) continue;
    if (UNSAFE_PATTERN.test(route)) continue;
    if (!all && !CORE_PATTERN.test(route)) continue;
    if (!routeFiles[route]) routeFiles[route] = file;
  }

  const routes = Object.keys(routeFiles).sort((a, b) => {
    if (a === "/") return -1;
    if (b === "/") return 1;
    return a.localeCompare(b);
  });

  return { appDirectory, routes, routeFiles };
}

function collectFilesSync(dir) {
  if (!existsSync(dir)) return [];
  const collected = [];
  const entries = readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      collected.push(...collectFilesSync(full));
    } else if (entry.isFile()) {
      collected.push(full);
    }
  }
  return collected.sort();
}

function sha256Files(baseDir, files, extra = []) {
  const hash = createHash("sha256");
  for (const tag of extra) {
    hash.update(String(tag)).update("\0");
  }
  for (const file of files) {
    if (!existsSync(file)) continue;
    hash.update(relative(baseDir, file).replace(/\\/g, "/")).update("\0");
    hash.update(readFileSync(file)).update("\0");
  }
  return hash.digest("hex");
}

export function computeLockfileFingerprint(rootDir = DEFAULT_ROOT) {
  const files = [
    resolve(rootDir, "package.json"),
    resolve(rootDir, "package-lock.json"),
    resolve(rootDir, "turbo.json"),
  ];
  const packagesDir = resolve(rootDir, "packages");
  if (existsSync(packagesDir)) {
    for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        const pkg = resolve(packagesDir, entry.name, "package.json");
        if (existsSync(pkg)) files.push(pkg);
      }
    }
  }
  for (const portal of PORTALS) {
    const pkg = resolve(rootDir, portal.directory, "package.json");
    if (existsSync(pkg)) files.push(pkg);
  }
  return sha256Files(rootDir, files.sort());
}

export function computeSharedPackagesFingerprint(rootDir = DEFAULT_ROOT) {
  const packagesDir = resolve(rootDir, "packages");
  const files = collectFilesSync(packagesDir);
  return sha256Files(rootDir, files);
}

export function computeNextConfigFingerprint(rootDir = DEFAULT_ROOT, portalDirectory) {
  const portalRoot = resolve(rootDir, portalDirectory);
  const files = [
    resolve(portalRoot, "package.json"),
    resolve(portalRoot, "next.config.ts"),
    resolve(portalRoot, "next.config.mjs"),
    resolve(portalRoot, "next.config.js"),
    resolve(portalRoot, "tsconfig.json"),
  ].filter((p) => existsSync(p));
  return sha256Files(rootDir, files.sort());
}

export function computeSanitizedEnvFingerprint(env = process.env) {
  // Hash only non-secret operational mode flags; never inspect or store secret values.
  const nonSecretConfig = {
    NODE_ENV: env.NODE_ENV || "development",
    GREENPLUS_BACKEND: env.GREENPLUS_BACKEND || "",
    GREENPLUS_DOCKER: env.GREENPLUS_DOCKER || "",
    GREENPLUS_AI_RUNTIME: env.GREENPLUS_AI_RUNTIME || "",
    hasPublicSupabaseUrl: Boolean(env.NEXT_PUBLIC_SUPABASE_URL),
    hasCanonicalGatewayUrl: Boolean(env.GREENPLUS_CANONICAL_GATEWAY_URL),
  };
  return createHash("sha256").update(JSON.stringify(nonSecretConfig)).digest("hex");
}

export function computePortalSourceFingerprints(rootDir, portal, routeFiles = {}, appDirectory = null) {
  const portalRoot = resolve(rootDir, portal.directory);
  const allPortalFiles = collectFilesSync(portalRoot);
  const pageFileToRoute = new Map(
    Object.entries(routeFiles).map(([route, abs]) => [resolve(abs), route]),
  );

  const sharedFiles = [];
  for (const abs of allPortalFiles) {
    if (!pageFileToRoute.has(resolve(abs))) {
      sharedFiles.push(abs);
    }
  }

  // Manager imports the shared staff implementation from web-admin.
  if (portal.key === "manager") sharedFiles.push(...collectFilesSync(resolve(rootDir, "web-admin")));
  const portalSharedFingerprint = sha256Files(rootDir, sharedFiles.sort());
  const routeFingerprints = {};
  for (const [route, abs] of Object.entries(routeFiles)) {
    const hash = createHash("sha256");
    hash.update(portalSharedFingerprint).update("\0");
    if (existsSync(abs)) {
      const rel = appDirectory
        ? relative(appDirectory, abs).replace(/\\/g, "/")
        : relative(portalRoot, abs).replace(/\\/g, "/");
      hash.update(rel).update("\0").update(readFileSync(abs)).update("\0");
    }
    routeFingerprints[route] = hash.digest("hex");
  }

  const sourceFingerprint = sha256Files(rootDir, [...new Set([...allPortalFiles, ...sharedFiles])].sort());
  return {
    sourceFingerprint,
    portalSharedFingerprint,
    routeFingerprints,
  };
}

export function readPrewarmManifest(manifestPath) {
  if (!existsSync(manifestPath)) {
    return { version: 1, portals: {} };
  }
  try {
    const parsed = JSON.parse(readFileSync(manifestPath, "utf8"));
    return {
      version: 1,
      portals: parsed?.portals && typeof parsed.portals === "object" ? parsed.portals : {},
    };
  } catch {
    return { version: 1, portals: {} };
  }
}

export function writePrewarmManifest(manifestPath, manifest) {
  mkdirSync(dirname(manifestPath), { recursive: true });
  const temp=manifestPath+"."+randomUUID()+".tmp";
  try {writeFileSync(temp, JSON.stringify(manifest, null, 2) + "\n","utf8");renameSync(temp,manifestPath);}
  finally {rmSync(temp,{force:true});}
}

export function planPortalPrewarm({
  portal,
  routes,
  currentFingerprints,
  previousEntry = null,
  force = false,
  all = false,
}) {
  if (force || !previousEntry) {
    return {
      mode: "full",
      reason: force ? "forced" : "no-manifest",
      routesToWarm: [...routes],
      skippedRoutes: [],
      skippedUnchanged: false,
    };
  }

  const envOrConfigChanged =
    previousEntry.lockfileFingerprint !== currentFingerprints.lockfileFingerprint ||
    previousEntry.sharedPackagesFingerprint !== currentFingerprints.sharedPackagesFingerprint ||
    previousEntry.nextConfigFingerprint !== currentFingerprints.nextConfigFingerprint ||
    previousEntry.runtimeVersion !== currentFingerprints.runtimeVersion ||
    previousEntry.envFingerprint !== currentFingerprints.envFingerprint ||
    (all && previousEntry.mode !== "all");

  if (envOrConfigChanged) {
    return {
      mode: "full",
      reason: "config-or-deps-changed",
      routesToWarm: [...routes],
      skippedRoutes: [],
      skippedUnchanged: false,
    };
  }

  const previousFailed = new Set([...(previousEntry.failedRoutes ?? []),...(previousEntry.deferredRoutes ?? [])]);
  const previouslyWarmed = new Set(previousEntry.warmedRoutes ?? []);
  if (
    previousEntry.sourceFingerprint === currentFingerprints.sourceFingerprint &&
    previousFailed.size === 0 &&
    routes.every((r) => previouslyWarmed.has(r))
  ) {
    return {
      mode: "skip",
      reason: "cache-hit",
      routesToWarm: [],
      skippedRoutes: [...routes],
      skippedUnchanged: true,
    };
  }

  if (
    previousEntry.portalSharedFingerprint &&
    previousEntry.portalSharedFingerprint === currentFingerprints.portalSharedFingerprint
  ) {
    const prevRouteHashes = previousEntry.routeFingerprints ?? {};
    const routesToWarm = [];
    const skippedRoutes = [];
    for (const route of routes) {
      const changed = prevRouteHashes[route] !== currentFingerprints.routeFingerprints?.[route];
      if (changed || previousFailed.has(route) || !previouslyWarmed.has(route)) {
        routesToWarm.push(route);
      } else {
        skippedRoutes.push(route);
      }
    }
    return {
      mode: routesToWarm.length ? "incremental" : "skip",
      reason: routesToWarm.length ? "route-level-changes" : "cache-hit",
      routesToWarm,
      skippedRoutes,
      skippedUnchanged: routesToWarm.length === 0,
    };
  }

  return {
    mode: "full",
    reason: `portal-${portal.directory}-shared-source-changed`,
    routesToWarm: [...routes],
    skippedRoutes: [],
    skippedUnchanged: false,
  };
}

async function waitForPortal(portal) {
  const startedAt = Date.now();

  while (Date.now() - startedAt < READY_TIMEOUT) {
    try {
      const response = await fetch(`http://127.0.0.1:${portal.port}/api/ready`, {
        redirect: "manual",
        signal: AbortSignal.timeout(5_000),
      });

      const body=await response.json().catch(()=>null);
      if(response.ok && body?.status==="ready" && body?.service===portal.directory)return true;
    } catch {
      // Server is still starting.
    }

    await delay(1500);
  }

  return false;
}

async function warmRoute(portal, route) {
  const startedAt = performance.now();
  const url = `http://127.0.0.1:${portal.port}${route}`;

  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT),
    });

    await response.arrayBuffer();
    const elapsed = Math.round(performance.now() - startedAt);

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location") || "";
      return { status: "SKIP", elapsed, detail: `Redirect: ${location}` };
    }

    if (response.status === 401 || response.status === 403) {
      return { status: "SKIP", elapsed, detail: `Protected (${response.status})` };
    }

    if (!response.ok) {
      return { status: "FAIL", elapsed, detail: `HTTP ${response.status}` };
    }

    return { status: "WARMED", elapsed, detail: `HTTP ${response.status}` };
  } catch (error) {
    return {
      status: "FAIL",
      elapsed: Math.round(performance.now() - startedAt),
      detail: error.message,
    };
  }
}

async function runPool(items, worker, concurrency) {
  let index = 0;
  const workers = Array.from({ length: concurrency }, async () => {
    while (index < items.length) {
      const item = items[index++];
      await worker(item);
    }
  });
  await Promise.all(workers);
}

export async function runPrewarm({
  rootDir = DEFAULT_ROOT,
  argv = process.argv.slice(2),
  env = process.env,
  manifestPath = resolve(rootDir, PREWARM_MANIFEST_REL),
  waitFn = waitForPortal,
  warmFn = warmRoute,
  log = console.log,
} = {}) {
  const { all, force, portal: selectedPortal } = parsePrewarmArgs(argv);
  const startedAt = performance.now();

  const summary = {
    WARMED: 0,
    SKIP: 0,
    CACHED: 0,
    FAIL: 0,
    UNAVAILABLE: 0,
  };

  const portals = selectedPortal
    ? PORTALS.filter((p) => p.key === selectedPortal)
    : PORTALS;

  const lockfileFingerprint = computeLockfileFingerprint(rootDir);
  const sharedPackagesFingerprint = computeSharedPackagesFingerprint(rootDir);
  const envFingerprint = computeSanitizedEnvFingerprint(env);
  const manifest = readPrewarmManifest(manifestPath);

  log("======================================");
  log(" GREENPLUS DEVELOPMENT PREWARM");
  log(` Mode: ${all ? "ALL STATIC ROUTES" : "CORE ROUTES"}${force ? " (FORCED)" : " (INCREMENTAL)"}`);
  log(` Portals: ${portals.map((p) => p.directory).join(", ")}`);
  log(` Concurrency: ${CONCURRENCY}`);
  log("======================================");

  const portalReports = {};

  for (const portal of portals) {
    const { appDirectory, routes, routeFiles } = await discoverRoutes(portal, { rootDir, all });
    const nextConfigFingerprint = computeNextConfigFingerprint(rootDir, portal.directory);
    const sourceInfo = computePortalSourceFingerprints(rootDir, portal, routeFiles, appDirectory);

    const currentFingerprints = {
      sourceFingerprint: sourceInfo.sourceFingerprint,
      portalSharedFingerprint: sourceInfo.portalSharedFingerprint,
      routeFingerprints: sourceInfo.routeFingerprints,
      lockfileFingerprint,
      sharedPackagesFingerprint,
      nextConfigFingerprint,
      runtimeVersion: process.version,
      envFingerprint,
    };

    const previousEntry = hasCompilerCache(resolve(rootDir,portal.directory,'.next/dev/cache')) 
      ? manifest.portals[portal.directory] ?? null : null;
    const plan = planPortalPrewarm({
      portal,
      routes,
      currentFingerprints,
      previousEntry,
      force,
      all,
    });

    if (plan.skippedUnchanged) {
      summary.CACHED += routes.length;
      portalReports[portal.directory] = {
        status: "CACHED",
        warmedRoutes: [],
        skippedRoutes: routes,
        failedRoutes: [],
        reason: plan.reason,
      };
      log(`\n[${portal.name}] Cache HIT (${routes.length} routes unchanged); skipping prewarm.`);
      continue;
    }

    log(`\n[${portal.name}] Waiting on :${portal.port} (${plan.routesToWarm.length}/${routes.length} routes queued, reason=${plan.reason})`);

    if (!(await waitFn(portal))) {
      summary.UNAVAILABLE++;
      log(`[UNAVAILABLE] ${portal.name} is not ready`);
      portalReports[portal.directory] = {
        status: "PORTAL_UNAVAILABLE",
        warmedRoutes: [],
        skippedRoutes: plan.skippedRoutes,
        failedRoutes: [],
        reason: "portal-not-ready",
      };
      continue;
    }

    let completed = 0;
    const warmedRoutes = [];
    const failedRoutes = [];
    const deferredRoutes = [];

    await runPool(
      plan.routesToWarm,
      async (route) => {
        const result = await warmFn(portal, route);
        completed++;
        summary[result.status]++;

        if (result.status === "FAIL") {
          failedRoutes.push(route);
        } else if(result.status === 'WARMED') {
          warmedRoutes.push(route);
        } else {
          deferredRoutes.push(route);
        }

        log(
          `[${portal.name} ${completed}/${plan.routesToWarm.length}] ` +
            `[${result.status}] ${route} (${result.elapsed}ms) ${result.detail}`,
        );
      },
      CONCURRENCY,
    );

    summary.CACHED += plan.skippedRoutes.length;

    const status = failedRoutes.length ? "PARTIAL_FAIL" : deferredRoutes.length ? "PARTIAL_AUTH_REQUIRED" : "READY";
    manifest.portals[portal.directory] = {
      portal: portal.directory,
      mode: all ? "all" : "core",
      ...currentFingerprints,
      routes,
      lastPrewarmAt: new Date().toISOString(),
      status,
      failedRoutes,
      deferredRoutes,
      warmedRoutes: [...plan.skippedRoutes,...warmedRoutes],
    };
    writePrewarmManifest(manifestPath,manifest);

    portalReports[portal.directory] = {
      status,
      warmedRoutes,
      skippedRoutes: plan.skippedRoutes,
      failedRoutes,
      deferredRoutes,
      reason: plan.reason,
    };
  }

  writePrewarmManifest(manifestPath, manifest);

  const elapsed = ((performance.now() - startedAt) / 1000).toFixed(1);

  log("\n======================================");
  log(" PREWARM SUMMARY");
  log(` Warmed: ${summary.WARMED}`);
  log(` Cached (skipped unchanged): ${summary.CACHED}`);
  log(` Skipped (auth/redirect): ${summary.SKIP}`);
  log(` Failed: ${summary.FAIL}; unavailable portals: ${summary.UNAVAILABLE}`);
  log(` Elapsed: ${elapsed}s`);
  log("======================================");
  log(`Manifest saved: ${manifestPath}`);
  log("Compiler cache is preserved in each portal's .next directory.");

  return { summary, portalReports, manifestPath, manifest };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  Promise.resolve().then(()=>runPrewarm({env:readRootEnv()})).then(({summary})=>{if(summary.FAIL||summary.UNAVAILABLE)process.exitCode=1;}).catch((error) => {
    console.error("[PREWARM ERROR]", error);
    process.exitCode = 1;
  });
}
