import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
export const React = require('react');
export const render = require('react-dom/server').renderToStaticMarkup;
const ts = require('typescript');
const componentModule = (defaultExport) => ({ __esModule: true, default: defaultExport });

/** Render the real component; replace only framework/browser adapters for Node SSR. */
export function loadComponent(url, { pathname = '/', search = '', overrides = {} } = {}) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(url, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  vm.runInNewContext(code, {
    exports,
    URL,
    URLSearchParams,
    require(id) {
      if (Object.hasOwn(overrides, id)) return overrides[id];
      if (id.endsWith('.css')) return componentModule(new Proxy({}, { get: (_, name) => String(name) }));
      if (id === 'next/navigation') return {
        usePathname: () => pathname,
        useSearchParams: () => new URLSearchParams(search),
        useRouter: () => ({ push() {}, replace() {} }),
      };
      if (id === 'next/link') return componentModule(({ children, prefetch: _prefetch, ...props }) => React.createElement('a', props, children));
      if (id === 'next/image') return componentModule(({ unoptimized: _unoptimized, ...props }) => React.createElement('img', props));
      return require(id);
    },
  }, { filename: String(url) });
  return exports.default;
}
