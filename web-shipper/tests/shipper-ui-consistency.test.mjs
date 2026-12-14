import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { React, render, loadComponent } from './helpers/render-component.mjs';

const source = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('dashboard, profile, and scan use the same shared shell', () => {
  for (const file of ['../src/frontend/dashboard/Dashboard.tsx','../src/frontend/profile/Profile.tsx','../src/frontend/scan/Scan.tsx']) {
    const data = source(file);
    assert.match(data, /import ShipperShell/);
    assert.match(data, /<ShipperShell\s/);
    assert.doesNotMatch(data, /<NavigationBar\s*\/>/);
  }
});

test('desktop and mobile navigation share routes and active state', () => {
  const destinations = ['/', '/scan', '/ai/chat', '/support', '/profile'];
  for (const [pathname, active] of [['/', '/'], ['/scan', '/scan'], ['/ai/chat', '/ai/chat'], ['/support/live', '/support'], ['/account-security', '/profile']]) {
    const Navigation = loadComponent(new URL('../src/frontend/dashboard/NavigationBar.tsx', import.meta.url), { pathname });
    const html = render(React.createElement(Navigation));
    const anchors = [...html.matchAll(/<a\b([^>]*)>/g)].map(([, attributes]) => ({
      href: attributes.match(/href="([^"]*)"/)?.[1],
      active: attributes.includes('aria-current="page"'),
    }));
    assert.deepEqual(anchors.map(a => new URL(a.href, 'https://greenplus.test').pathname), destinations);
    assert.deepEqual(anchors.filter(a => a.active).map(a => new URL(a.href, 'https://greenplus.test').pathname), [active]);
  }
});

test('a fixed scrollbar gutter and scrolling prevent horizontal tab jumps', () => {
  const css = source('../src/app/globals.css');
  assert.match(css, /scrollbar-gutter:\s*stable/);
  assert.match(css, /overflow-y:\s*scroll/);
  assert.match(css, /\.gp-app\s*\{/);
});

test('login feedback is accessible and inputs stay in the scoped mobile layout', () => {
  const login = source('../src/app/login/page.tsx');
  const css = source('../src/app/login/login.module.css');
  assert.match(login, /role="alert"/);
  assert.match(login, /className=\{styles\.alert\}/);
  assert.match(login, /className=\{styles\.field\}/);
  assert.match(login, /import styles from "\.\/login\.module\.css"/);
  assert.match(css, /\.field\s*\{[^}]*display:\s*flex/s);
  assert.match(css, /\.input\s*\{[^}]*min-width:\s*0/s);
  assert.doesNotMatch(login, /h-\[84px\]/);
});

test('search result, map and sign-out confirmation use one modal', () => {
  for (const file of ['../src/frontend/scan/Scan.tsx','../src/frontend/profile/Profile.tsx','../src/frontend/map/DeliveryMapPanel.tsx']) {
    const data = source(file);
    assert.match(data, /import Modal/);
    assert.match(data, /<Modal\s/);
  }
  const Dialog = loadComponent(new URL('../src/frontend/shared/ModalDialog.tsx', import.meta.url));
  const html = render(React.createElement(Dialog, { title: 'Xác nhận đơn giao', description: 'Kiểm tra đúng người nhận.', icon: () => React.createElement('span', { 'aria-hidden': true }), onClose() {} }, 'Nội dung'));
  assert.match(html, /<dialog\b/);
  const titleId = html.match(/aria-labelledby="([^"]+)"/)?.[1];
  const descriptionId = html.match(/aria-describedby="([^"]+)"/)?.[1];
  assert.ok(titleId && html.includes(`id="${titleId}"`));
  assert.ok(descriptionId && html.includes(`id="${descriptionId}"`));
  assert.ok(html.includes('Xác nhận đơn giao') && html.includes('Kiểm tra đúng người nhận.'));
  // Opening in the browser uses the native top layer, not an ARIA-only wrapper.
  assert.match(source('../src/frontend/shared/ModalDialog.tsx'), /dialog\.showModal\(\)/);
});
