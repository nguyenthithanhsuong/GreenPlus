import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeShipperProfile } from '../src/lib/shipper-profile.mjs';
import { React, render, loadComponent } from './helpers/render-component.mjs';

const content = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');

test('profile accepts and trims contact fields only', () => {
  assert.deepEqual(normalizeShipperProfile({ name: '  Nguyen  Van  A ', phone: '+84901234567', address: '  Ho Chi Minh  ' }),
    { name: 'Nguyen Van A', phone: '+84901234567', address: 'Ho Chi Minh' });
  assert.deepEqual(normalizeShipperProfile({ name: 'Nguyen Van B', phone: '', address: '' }),
    { name: 'Nguyen Van B', phone: null, address: null });
});

test('profile rejects unknown fields including role, email, user ID and store ID', () => {
  for (const key of ['email','role_id','store_id','user_id','status','password']) {
    assert.equal(normalizeShipperProfile({ name: 'Shipper Name', phone: '', address: '', [key]: 'malicious' }), null);
  }
});

test('profile rejects malformed and excessive contact data', () => {
  for (const payload of [null, [], {}, {name:'a',phone:'',address:''},
    {name:'Name', phone:'abc',address:''}, {name:'Name',phone:'',address:'a'.repeat(501)},
    {name:'Name',phone:7,address:''}]) assert.equal(normalizeShipperProfile(payload), null);
});

test('profile edits require cookie-based shipper authentication and guard origin', () => {
  const route = content('../src/app/api/auth/me/route.ts');
  assert.match(route, /export async function PATCH/);
  assert.match(route, /requireShipper\(\)/);
  assert.match(route, /get\("origin"\)/);
  assert.match(route, /\.eq\("user_id", user\.user_id\)/);
  assert.match(route, /normalizeShipperProfile/);
  assert.doesNotMatch(route, /localhost:300[012]|GREENPLUS_SHIPPER_API_BASE_URL/);
});

test('password update verifies current password and compares previous hash', () => {
  const route = content('../src/app/api/auth/change-password/route.ts');
  assert.match(route, /requireShipper\(\)/);
  assert.match(route, /verifyPassword/);
  assert.match(route, /hashPassword/);
  assert.match(route, /\.eq\("password", data\.password\)/);
  assert.match(route, /get\("origin"\)/);
});

test('Shipper shell exposes a labelled workspace on the semantic responsive canvas', () => {
  const Shell = loadComponent(new URL('../src/frontend/shared/ShipperShell.tsx', import.meta.url), {
    pathname: '/profile',
    overrides: { '../dashboard/NavigationBar': { __esModule: true, default: () => React.createElement('span', null, 'Điều hướng') } },
  });
  const html = render(React.createElement(Shell, { title: 'Cá nhân', description: 'Thông tin tài khoản', icon: 'profile' }, 'Hồ sơ'));
  assert.match(html, /data-gp-shipper-shell/);
  assert.match(html, /<h1>Cá nhân<\/h1>/);
  assert.match(html, /aria-label="Điều hướng chính"/);
  assert.match(html, /<main\b[^>]*id="[^"]+"/);
  const css = content('../src/frontend/shared/ShipperShell.module.css');
  assert.match(css, /background:\s*var\(--gp-canvas\)/);
  assert.match(css, /@media\s*\(min-width:\s*1024px\)/);
  assert.match(css, /grid-template-columns:\s*216px\s+minmax\(0,\s*1fr\)/);
});
