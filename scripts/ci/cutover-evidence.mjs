import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { resolve } from 'node:path';

export const matrixPath = 'docs/cutover/ACCEPTANCE_MATRIX.md';
const containerModes = ['Containers Online', 'Containers Canonical'];
export const scopes = ['D1', 'D2 Basic', 'D2 Pro', 'D2 Enterprise', 'D3', 'D4', 'Android', 'iOS', ...containerModes];
export const readinessChecks = {
  G01: 'Required CI, lint, typecheck, build, unit, HTTP integration, Playwright and security checks',
  G02: 'Fresh and historical-to-current DB migrations, checksums, pgTAP, RLS and rollback',
  G03: 'Backup and restore rehearsal and rollback runbook',
  G04: 'Startup, cache recovery, observability and scoped performance',
  G05: 'Platform Admin provider control, readiness and audited rollback',
  G06: 'Hosted configuration, secrets, external integrations and secure cutover procedure',
  G07: 'Android Customer and Shipper signing, asset links, test release and supported device behavior',
  G08: 'iOS Customer and Shipper installation, upgrade and supported device behavior',
};

const numbered = (prefix, total) => Array.from({ length: total }, (_, i) => prefix + String(i + 1).padStart(2, '0'));
export const requiredIds = [...numbered('UC', 53), ...numbered('A', 33), 'D1', 'D2', 'D3', 'D4', ...Object.keys(readinessChecks), ...numbered('CP', 12)];
const [d1, basic, pro, enterprise, d3, d4, android, ios] = scopes;
const docker = [basic, pro, enterprise];
const local = [d1, ...docker];
const hosted = [d3, d4];
const web = [...local, ...hosted];
const mobile = [android, ios];
const scoped = {
  A01: docker, A03: docker, A07: [...docker, d4], A09: [...docker, d4],
  A11: [...docker, d4], A12: [d1], A13: local, A16: docker, A21: [...docker, d4],
  A22: [...docker, d4], A23: [...docker, d4], A24: [d1, d3], A27: [d3], A28: [d4],
  D1: [d1], D2: docker, D3: [d3], D4: [d4],
  G02: local, G03: local, G05: web, G06: hosted, G07: [android], G08: [ios],
  CP01: [...web, ...containerModes],
  CP02: [...local, ...containerModes],
  CP03: [...web, ...containerModes, ...mobile],
  CP04: [...web, ...containerModes],
  CP05: [...local, ...containerModes],
  CP06: [...web, ...containerModes],
  CP07: docker,
  CP08: web, CP09: web,
  CP10: [...web, ...containerModes],
  CP11: local,
  CP12: [...web, ...containerModes],
};
const mobileCases = new Set([...numbered('UC', 6), ...numbered('UC', 53).slice(31), 'A15', 'G01']);

export const requiredScopes = id => scoped[id] ?? (mobileCases.has(id) ? [...web, ...mobile] : web);

export function candidateFingerprint(root) {
  const paths = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: root, encoding: 'utf8', timeout: 30_000, maxBuffer: 16 * 1024 * 1024,
  }).split('\0').filter(Boolean);
  const files = [...new Set(paths)].sort().filter(path => path !== matrixPath && path !== 'CUTOVER_PROGRESS.md');
  if (!files.length) throw new Error('Git returned an empty candidate');
  const hash = createHash('sha256');
  const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  for (const path of files) {
    const absolute = resolve(root, path);
    const file = lstatSync(absolute, { throwIfNoEntry: false });
    let contents = Buffer.alloc(0);
    let type = 'missing';
    if (file?.isSymbolicLink()) {
      contents = readlinkSync(absolute, { encoding: 'buffer' });
      type = 'symlink';
    } else if (file?.isFile()) {
      contents = readFileSync(absolute);
      type = 'file';
      // Git can check text out with either newline convention.
      if (!contents.includes(0)) {
        try {
          contents = Buffer.from(utf8.decode(contents).replaceAll('\r\n', '\n'));
        } catch { /* Preserve non-UTF-8 bytes. */ }
      }
    } else if (file) {
      throw new Error('Unsupported candidate path: ' + path);
    }
    hash.update(JSON.stringify([path, type, contents.length])).update('\0').update(contents);
  }
  return 'sha256:' + hash.digest('hex');
}

export const matrixHeader = ['ID', 'Requirement', 'Applicable roles', ...scopes];
export const evidenceHeader = ['Evidence', 'Candidate', 'UTC', 'Scope', 'Kind', 'Roles', 'Requirements', 'Command and location', 'Exit', 'Expected', 'Observed', 'Negative checks', 'Artifact'];
const roleNames = { A: 'Admin', M: 'Manager', E: 'Employee', S: 'Shipper', C: 'Customer', P: 'Guest', J: 'System', O: 'Operator' };
const useCaseRoles = [
  'AMESC', 'AMESC', 'AMESC', 'AMESC', 'SC', 'AMESC', 'A', 'AM', 'AM', 'AMCP',
  'ME', 'AME', 'AMECP', 'AMECP', 'AME', 'AME', 'AMESC', 'MES', 'AMC', 'ACP',
  'AMEC', 'AM', 'AM', 'AM', 'AMJ', 'A', 'AM', 'AMC', 'AM', 'MJ', 'M',
  'S', 'MS', 'S', 'MESC', 'SC', 'MS', 'PC', 'CP', 'CP', 'AMECP', 'C',
  'C', 'AMC', 'C', 'MESC', 'MECJ', 'AMC', 'AMC', 'AMCP', 'CP', 'C', 'CJ',
];
const acceptanceRoles = [
  'O', 'AMESC', 'CP', 'C', 'C', 'MESC', 'AMO', 'AMESC', 'AMESC', 'AMESC',
  'AMESC', 'AMESC', 'O', 'AO', 'O', 'AO', 'AMES', 'AMESC', 'AME', 'AMESC',
  'AM', 'AM', 'AO', 'AM', 'AME', 'AMESC', 'AMESC', 'AMESCO', 'AMSC', 'O',
  'AMESC', 'AM', 'O',
];
const releaseRoles = {
  D1: 'AMESC', D2: 'AMESC', D3: 'AMESC', D4: 'AMESCO',
  G01: 'O', G02: 'O', G03: 'O', G04: 'O', G05: 'AO', G06: 'O', G07: 'SC', G08: 'SC',
  CP01: 'AMESCO', CP02: 'AMESCO', CP03: 'O', CP04: 'AO',
  CP05: 'AMESCO', CP06: 'AO', CP07: 'AMO', CP08: 'AMO',
  CP09: 'AMO', CP10: 'AMESCJ', CP11: 'AMESC', CP12: 'O',
};
export function requiredRolesFor(id) {
  const codes = releaseRoles[id] ?? (id.startsWith('UC') ? useCaseRoles : acceptanceRoles)[Number(id.match(/\d+$/)?.[0]) - 1];
  return [...codes].map(code => roleNames[code]);
}

const knownRoles = new Set(Object.values(roleNames));
const portalNames = ['web-admin', 'web-manager', 'web-shipper', 'web-client'];
const statuses = ['FAIL', 'BLOCKED', 'NOT TESTED'];
const splitList = value => value.split(',').map(item => item.trim());

function readTable(source, header, allowed, errors) {
  const marker = '| ' + header.join(' | ') + ' |';
  const lines = source.split(/\r?\n/);
  const start = lines.indexOf(marker);
  if (start < 0 || start !== lines.lastIndexOf(marker)) throw new Error('Expected exactly one ' + header[0] + ' table');
  const rows = new Map();
  for (const line of lines.slice(start + 2)) {
    if (!line.startsWith('|') || !line.endsWith('|')) break;
    const [id, ...cells] = line.slice(1, -1).split(/(?<!\\)\|/).map(value => value.trim());
    if (cells.length + 1 !== header.length || !allowed(id) || rows.has(id)) {
      errors.push('Invalid or duplicate ' + header[0] + ' row: ' + id);
    } else {
      rows.set(id, cells);
    }
  }
  return rows;
}

function checkEvidence(entry, id, candidate, scope, now) {
  if (!entry) return false;
  const [revision, utc, runScope, kind, roles, requirements, command, exit, expected, observed, negative, artifact] = entry;
  const time = Date.parse(utc);
  const isContainerMode = containerModes.includes(scope);
  const acceptedKinds = mobile.includes(scope) ? ['device']
    : hosted.includes(scope) || isContainerMode ? ['runtime', 'integration'] : ['runtime', 'database', 'integration', 'ci'];
  const linked = splitList(requirements);
  return revision === candidate && runScope === scope && acceptedKinds.includes(kind)
    && (!isContainerMode || portalNames.every(portal => observed.split(/[^a-z0-9-]+/i).includes(portal)))
    && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(utc)
    && Number.isFinite(time) && new Date(time).toISOString().replace('.000Z', 'Z') === utc && time <= now
    && exit === '0' && splitList(roles).every(role => knownRoles.has(role))
    && linked.includes(id) && linked.every(requirement => requiredIds.includes(requirement))
    && [command, expected, observed, negative, artifact].every(value => value && !/^(?:-|tbd|pending)$/i.test(value));
}

export function validateCutoverEvidence(source, candidate, now = Date.now()) {
  if (!/^sha256:[a-f0-9]{64}$/.test(candidate)) throw new Error('Invalid candidate fingerprint');
  const errors = [];
  const rows = readTable(source, matrixHeader, id => requiredIds.includes(id), errors);
  const evidence = readTable(source, evidenceHeader, id => /^E\d{3,}$/.test(id), errors);
  const summary = { PASS: 0, FAIL: 0, BLOCKED: 0, 'NOT TESTED': 0, INVALID: 0 };
  for (const id of requiredIds) {
    const row = rows.get(id);
    if (!row) {
      errors.push('Missing requirement ' + id);
      summary.INVALID++;
      continue;
    }
    const [requirement, roles, ...states] = row;
    const requiredRoles = splitList(roles);
    const mandatory = requiredScopes(id);
    const before = errors.length;
    const failures = [];
    if (!requirement || requiredRoles.join(',') !== requiredRolesFor(id).join(',')) errors.push(id + ' lacks requirement or required roles');
    for (const [index, scope] of scopes.entries()) {
      const state = states[index];
      if (!mandatory.includes(scope) && /^N\/A .+/.test(state)) continue;
      if (statuses.includes(state)) {
        failures.push(state);
        errors.push(id + ' ' + scope + ': ' + state);
        continue;
      }
      const refs = /^PASS (E\d{3,}(?:, E\d{3,})*)$/.exec(state)?.[1].split(', ') ?? [];
      const entries = refs.map(ref => evidence.get(ref));
      const coveredRoles = new Set(entries.flatMap(entry => splitList(entry?.[4] ?? '')));
      const expectedRoles = mobile.includes(scope)
        ? requiredRoles.filter(role => !['Admin', 'Manager', 'Employee'].includes(role)) : requiredRoles;
      if (!refs.length || new Set(refs).size !== refs.length
        || entries.some(entry => !checkEvidence(entry, id, candidate, scope, now))
        || expectedRoles.some(role => !coveredRoles.has(role))) {
        errors.push(id + ' ' + scope + ': invalid, incomplete or stale PASS evidence');
      }
    }
    const status = statuses.find(value => failures.includes(value)) ?? (errors.length === before ? 'PASS' : 'INVALID');
    summary[status]++;
  }
  return { candidate, applicationParity: errors.length === 0, summary, errors };
}
