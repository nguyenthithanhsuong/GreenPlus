/** Persistent non-destructive cache inspection for dependencies and portal .next builds. */
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';

export const DEPENDENCY_MANIFEST_REL = '.greenplus/cache/deps-manifest.json';

const PORTALS = ['web-admin', 'web-manager', 'web-shipper', 'web-client'];

function npmCommand(args, runCommand, options){
  // .cmd launch via spawnSync without shell fails on Windows. Arguments are
  // fixed by the caller; never interpolate external values into a shell.
  if(process.env.npm_execpath?.endsWith('.js') && existsSync(process.env.npm_execpath))
    return runCommand(process.execPath,[process.env.npm_execpath,...args],options);
  if(process.platform==='win32')
    return runCommand(process.env.ComSpec || 'cmd.exe',['/d','/s','/c','npm.cmd',...args],options);
  return runCommand('npm',args,options);
}
function detectNpmVersion(runCommand = spawnSync) {
  const agent = process.env.npm_config_user_agent ?? '';
  const match = /\bnpm\/([0-9.]+)\b/i.exec(agent);
  if (match) return match[1];
  try {
    const res = npmCommand(['--version'],runCommand,{
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
      windowsHide: true,
    });
    if (!res.error && res.status === 0 && res.stdout?.trim()) {
      return res.stdout.trim();
    }
  } catch {
    // Fallback below if npm binary cannot be probed cleanly.
  }
  return 'unknown';
}

function listWorkspaceManifestPaths(root) {
  const fixed = [
    'package.json',
    'package-lock.json',
    'turbo.json',
    ...PORTALS.map(portal => `${portal}/package.json`),
  ];
  const packagesDir = resolve(root, 'packages');
  if (existsSync(packagesDir)) {
    try {
      const entries = readdirSync(packagesDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const rel = `packages/${entry.name}/package.json`;
        if (existsSync(resolve(root, rel))) fixed.push(rel);
      }
    } catch {
      // Ignore unreadable packages dir and hash existing fixed manifests.
    }
  }
  return [...new Set(fixed)].sort();
}

export function computeDependencyFingerprint(
  root,
  { nodeVersion = process.version, npmVersion, runCommand = spawnSync } = {},
) {
  const resolvedNpm = npmVersion ?? detectNpmVersion(runCommand);
  const hash = createHash('sha256');
  const manifests = listWorkspaceManifestPaths(root);
  const included = [];
  hash.update(`node:${nodeVersion}\0npm:${resolvedNpm}\0platform:${process.platform}\0arch:${process.arch}\0`);
  for (const rel of manifests) {
    const abs = resolve(root, rel);
    if (!existsSync(abs)) continue;
    included.push(rel);
    hash.update(rel).update('\0').update(readFileSync(abs)).update('\0');
  }
  return {
    fingerprint: hash.digest('hex'),
    nodeVersion,
    npmVersion: resolvedNpm,
    manifests: included,
  };
}

function checkPortalBins(root) {
  const portalsReady = {};
  let allReady = existsSync(resolve(root, 'node_modules'));
  for (const portal of PORTALS) {
    const pkgPath = resolve(root, portal, 'package.json');
    let hasNext = false;
    if (existsSync(pkgPath)) {
      try {
        const req = createRequire(pkgPath);
        const bin = req.resolve('next/dist/bin/next');
        hasNext = existsSync(bin);
      } catch {
        hasNext = false;
      }
    }
    portalsReady[portal] = hasNext;
    if (!hasNext) allReady = false;
  }
  return { allReady, portalsReady };
}

function installedLockHash(root) {
  try {return createHash('sha256').update(readFileSync(resolve(root,'node_modules/.package-lock.json'))).digest('hex');}
  catch {return null;}
}
function writeDependencyManifest(manifestPath, payload) {
  mkdirSync(dirname(manifestPath), { recursive: true });
  const temp=manifestPath+'.'+randomUUID()+'.tmp';
  try {writeFileSync(temp,JSON.stringify(payload,null,2)+'\n','utf8');renameSync(temp,manifestPath);}
  finally {rmSync(temp,{force:true});}
}

export function inspectDependencyCache(
  root,
  { persistIfUnrecorded = true, nodeVersion = process.version, npmVersion, runCommand = spawnSync } = {},
) {
  const manifestPath = resolve(root, DEPENDENCY_MANIFEST_REL);
  const current = computeDependencyFingerprint(root, { nodeVersion, npmVersion, runCommand });
  const { allReady, portalsReady } = checkPortalBins(root);

  let previous = null;
  if (existsSync(manifestPath)) {
    try {
      previous = JSON.parse(readFileSync(manifestPath, 'utf8'));
    } catch {
      previous = null;
    }
  }

  if (!allReady) {
    return {
      status: 'MISSING',
      fingerprint: current.fingerprint,
      previousFingerprint: previous?.fingerprint ?? null,
      manifestPath,
      portalsReady,
      nodeVersion: current.nodeVersion,
      npmVersion: current.npmVersion,
      hint: 'Missing node_modules or portal Next binary. Run npm run update (no automatic install during dev).',
    };
  }

  const lockHash=installedLockHash(root);
  // The presence of a Next binary is not evidence of a successful install
  // against this lockfile. Do not silently label an untracked tree a HIT.
  if (!previous?.fingerprint || !previous.installedLockHash || !lockHash) {
    return {
      status: 'UNVERIFIED', fingerprint: current.fingerprint,
      previousFingerprint: previous?.fingerprint ?? null, manifestPath, portalsReady,
      nodeVersion: current.nodeVersion, npmVersion: current.npmVersion,
      hint: 'Existing dependencies can be reused but install state is unverified. Run npm run update once to reconcile.',
    };
  }

  if (previous.fingerprint !== current.fingerprint || previous.installedLockHash !== lockHash) {
    return {
      status: 'DRIFTED',
      fingerprint: current.fingerprint,
      previousFingerprint: previous.fingerprint,
      manifestPath,
      portalsReady,
      nodeVersion: current.nodeVersion,
      npmVersion: current.npmVersion,
      hint: 'Dependency manifests or Node/npm version changed; reusing existing node_modules. Run npm run update to reconcile.',
    };
  }

  return {
    status: 'HIT',
    fingerprint: current.fingerprint,
    previousFingerprint: previous.fingerprint,
    manifestPath,
    portalsReady,
    nodeVersion: current.nodeVersion,
    npmVersion: current.npmVersion,
    hint: 'Dependency cache HIT (lockfile, workspace manifests, Node/npm match).',
  };
}

export function syncDependencyCache(
  root,
  { runCommand = spawnSync, nodeVersion = process.version, npmVersion } = {},
) {
  const before = inspectDependencyCache(root, {
    persistIfUnrecorded: false,
    nodeVersion,
    npmVersion,
    runCommand,
  });

  if (before.status === 'HIT') return {action:'reused',...before};

  const result = npmCommand(['install', '--prefer-offline', '--no-audit', '--no-fund'],runCommand,{
    cwd:root,stdio:'inherit',timeout:900000,windowsHide:true,
  });

  if (result.error || result.status !== 0) {
    throw new Error(
      `npm install failed (${result.status ?? result.error?.code ?? 'unknown'}). Existing node_modules was not deleted.`,
    );
  }

  const after = inspectDependencyCache(root, {
    persistIfUnrecorded: true,
    nodeVersion,
    npmVersion,
    runCommand,
  });
  const lockHash=installedLockHash(root);
  if(after.status==='MISSING'||!lockHash)throw Error('npm install did not produce a complete dependency cache (Next binaries or npm installed lock missing).');
  const current = computeDependencyFingerprint(root, { nodeVersion, npmVersion, runCommand });
  writeDependencyManifest(after.manifestPath, {
    fingerprint: current.fingerprint,
    installedLockHash:lockHash,
    nodeVersion: current.nodeVersion,
    npmVersion: current.npmVersion,
    manifests: current.manifests,
    updatedAt: new Date().toISOString(),
  });
  return { action: 'installed', ...after, status: 'HIT' };
}

export function hasCompilerCache(path) {
  if(!existsSync(path))return false;
  const queue=[path];
  let inspected=0;
  try {
    while(queue.length && inspected<1000){
      const directory=queue.shift();
      for(const entry of readdirSync(directory,{withFileTypes:true})){
        if(++inspected>1000)return false;
        const file=resolve(directory,entry.name);
        if(entry.isFile() && entry.name!=='.gitkeep' && statSync(file).size>0)return true;
        if(entry.isDirectory())queue.push(file);
      }
    }
  }catch{}
  return false;
}
export function inspectNextCaches(root) {
  const report = {};
  for (const portal of PORTALS) {
    const nextDir = resolve(root, portal, '.next');
    const devDir = resolve(nextDir, 'dev');
    const cacheDir = resolve(nextDir, 'cache');
    const buildId = resolve(nextDir, 'BUILD_ID');
    let exists = false;
    let hasDevCache = false;
    let hasBuildCache = false;
    let mtimeMs = null;

    if (existsSync(nextDir)) {
      exists = true;
      try {
        mtimeMs = statSync(nextDir).mtimeMs;
      } catch {
        mtimeMs = null;
      }
      hasDevCache = hasCompilerCache(resolve(devDir,'cache'));
      hasBuildCache = existsSync(buildId) || hasCompilerCache(cacheDir);
    }

    report[portal] = {
      portal,
      path: nextDir,
      exists,
      hasDevCache,
      hasBuildCache,
      mtimeMs,
      status: exists && (hasDevCache || hasBuildCache) ? 'HIT' : 'COLD',
    };
  }
  return report;
}
