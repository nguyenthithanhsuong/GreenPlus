import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evidenceHeader, matrixHeader, requiredIds, requiredRolesFor, requiredScopes, scopes,
  validateCutoverEvidence,
} from '../scripts/ci/cutover-evidence.mjs';

const candidate = 'sha256:' + 'a'.repeat(64);
const currentTime = Date.parse('2026-12-18T08:00:00Z');
const row = values => '| ' + values.join(' | ') + ' |';
const separator = header => row(header.map(() => '---'));

function fixture(edit = {}) {
  const references = scopes.map((_, index) => 'E' + String(index + 1).padStart(3, '0'));
  const matrix = requiredIds.map(id => [
    id, 'Synthetic validator fixture', requiredRolesFor(id).join(', '),
    ...scopes.map((scope, index) => requiredScopes(id).includes(scope)
      ? 'PASS ' + references[index] : 'N/A fixture scope'),
  ]);
  const logs = scopes.map((scope, index) => [
    references[index], candidate, '2026-12-18T07:59:00Z', scope,
    scope === 'Android' || scope === 'iOS' ? 'device' : 'runtime',
    'Admin, Manager, Employee, Shipper, Customer, Guest, System, Operator',
    requiredIds.filter(id => requiredScopes(id).includes(scope)).join(', '),
    'synthetic command', '0', 'synthetic expectation',
    'synthetic readback for web-admin, web-manager, web-shipper and web-client',
    'synthetic denial', 'fixture only',
  ]);
  edit.matrix?.(matrix);
  edit.evidence?.(logs);
  return [row(matrixHeader), separator(matrixHeader), ...matrix.map(row), '',
    row(evidenceHeader), separator(evidenceHeader), ...logs.map(row)].join('\n');
}

test('current complete evidence is required for every scope and role', () => {
  const report = validateCutoverEvidence(fixture(), candidate, currentTime);
  assert.deepEqual(report.errors, []);
  assert.equal(report.applicationParity, true);
  assert.equal(report.summary.PASS, requiredIds.length);

  for (const state of ['FAIL', 'BLOCKED', 'NOT TESTED', 'N/A waived']) {
    const report = validateCutoverEvidence(fixture({ matrix: rows => { rows[0][3] = state; } }), candidate, currentTime);
    assert.equal(report.applicationParity, false);
    assert.match(report.errors.join('\n'), /UC01 D1/);
  }
});

test('control-plane rows and both real four-portal container scopes are mandatory', () => {
  const report = validateCutoverEvidence(fixture({
    matrix: rows => rows.splice(rows.findIndex(([id]) => id === 'CP12'), 1),
    evidence: rows => {
      rows.find(entry => entry[3] === 'Containers Online')[4] = 'ci';
      rows.find(entry => entry[3] === 'Containers Canonical')[10] = 'web-admin, web-shipper and web-client';
    },
  }), candidate, currentTime);
  assert.equal(report.applicationParity, false);
  for (const error of ['Missing requirement CP12', 'CP05 Containers Online', 'CP05 Containers Canonical']) {
    assert.ok(report.errors.some(message => message.startsWith(error)), error);
  }
});

test('gate rejects duplicate, missing and stale evidence, unit-only evidence and missing roles', () => {
  const report = validateCutoverEvidence(fixture({
    matrix: rows => {
      rows.splice(2, 1);
      rows.push([...rows[0]]);
      rows[0][2] = 'Customer';
    },
    evidence: rows => {
      rows[0][1] = 'sha256:' + 'b'.repeat(64);
      rows[1][4] = 'unit';
      rows[2][5] = 'Customer';
      rows.push([...rows[3]]);
    },
  }), candidate, currentTime);
  assert.equal(report.applicationParity, false);
  for (const message of ['duplicate ID row: UC01', 'Missing requirement UC03', 'duplicate Evidence row: E004',
    'UC01 lacks requirement or required roles', 'UC01 D1', 'UC02 D2 Basic', 'UC02 D2 Pro']) {
    assert.ok(report.errors.some(error => error.includes(message)), message);
  }
});
