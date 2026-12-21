import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import {
  THEME_BOOTSTRAP_SCRIPT, THEME_STORAGE_KEY, ACCENT_STORAGE_KEY,
  chooseTheme, preferenceSnapshot, accentSnapshot, subscribePreference,
} from '../packages/support-ui/theme-preference.ts';

test('pre-paint theme respects explicit choices, OS fallback and allowlists stored accent values', () => {
  for (const [saved, systemDark, expected] of [
    ['light', true, 'light'], ['dark', false, 'dark'], ['system', true, 'dark'],
    ['system', false, 'light'], [null, true, 'dark'], ['invalid', false, 'light'],
  ]) {
    const root = { dataset: {}, style: {} };
    runInNewContext(THEME_BOOTSTRAP_SCRIPT, {
      document: { documentElement: root }, matchMedia: () => ({ matches: systemDark }),
      localStorage: { getItem: key => key === THEME_STORAGE_KEY ? saved : '</script><script>alert(1)</script>' },
    });
    assert.equal(root.dataset.gpTheme, expected);
    assert.equal(root.style.colorScheme, expected);
    assert.equal(root.dataset.gpAccent, 'emerald');
  }
  const root = { dataset: {}, style: {} };
  runInNewContext(THEME_BOOTSTRAP_SCRIPT, {
    document: { documentElement: root }, matchMedia: () => ({ matches: false }),
    localStorage: { getItem: key => key === ACCENT_STORAGE_KEY ? 'ocean' : 'dark' },
  });
  assert.equal(root.dataset.gpAccent, 'ocean');
});

test('pre-paint script follows OS preference when access to storage is denied', () => {
  const root = { dataset: {}, style: {} };
  runInNewContext(THEME_BOOTSTRAP_SCRIPT, {
    document: { documentElement: root }, matchMedia: () => ({ matches: true }),
    get localStorage() { throw Error('SecurityError'); },
  });
  assert.equal(root.dataset.gpTheme, 'dark');
  assert.equal(root.dataset.gpAccent, 'emerald');
});

test('theme remains usable for this page when browser storage is unavailable', t => {
  const target = new EventTarget();
  Object.defineProperty(target, 'localStorage', { get() { throw Error('SecurityError'); } });
  target.matchMedia = () => ({ matches: true });
  globalThis.window = target;
  globalThis.document = { documentElement: { dataset: {}, style: {} } };
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  chooseTheme('light');
  assert.equal(preferenceSnapshot(), 'light');
  assert.equal(document.documentElement.dataset.gpTheme, 'light');
  assert.equal(accentSnapshot(), 'emerald');
  chooseTheme('system');
  assert.equal(document.documentElement.dataset.gpTheme, 'dark');

  let notifications = 0;
  const stop = subscribePreference(() => notifications++);
  const storageEvent = key => Object.assign(new Event('storage'), { key });
  target.dispatchEvent(storageEvent('unrelated-app-key'));
  assert.equal(notifications, 0);
  target.dispatchEvent(storageEvent(null));
  assert.equal(notifications, 1);
  assert.equal(preferenceSnapshot(), 'system');
  stop();
  target.dispatchEvent(storageEvent(THEME_STORAGE_KEY));
  assert.equal(notifications, 1);
});
