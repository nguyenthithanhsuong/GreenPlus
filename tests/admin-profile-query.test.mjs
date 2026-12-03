import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
const read = file => readFileSync(new URL('../'+file, import.meta.url), 'utf8');
const hook = read('web-admin/frontend/shared/useCurrentUserProfile.ts');
test('admin profile consumers share the existing React Query provider', () => {
  assert.match(read('web-admin/src/app/providers.tsx'), /<QueryClientProvider client=\{queryClient\}>/);
  assert.match(hook, /useQuery\(/);
  assert.match(hook, /\["admin-current-profile", userId, sessionId\]/);
  assert.doesNotMatch(hook, /useEffect\(|setRefreshToken/);
  assert.equal((hook.match(/fetch\("\/api\/users\/me"/g) ?? []).length, 1);
});
test('shared profile query is session-scoped and bounded, with explicit refresh', () => {
  assert.match(hook, /initialized && accessToken && userId && sessionId/);
  assert.match(hook, /payload\.item\.user_id !== userId/);
  assert.match(hook, /staleTime: 30_000/);
  assert.match(hook, /retry: false/);
  assert.match(hook, /refetchOnWindowFocus: false/);
  assert.match(hook, /invalidateQueries\(\{ queryKey, exact: true \}\)/);
  assert.match(hook, /Authorization: `Bearer \$\{accessToken\}`/);
});
