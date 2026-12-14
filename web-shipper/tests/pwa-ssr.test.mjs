import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
const require = createRequire(import.meta.url);
const React = require("react"),
  { renderToStaticMarkup } = require("react-dom/server"),
  ts = require("typescript");

test("PWA provider renders workspace on the server without browser globals or install/offline flashes", () => {
  const filename = new URL("../src/app/PwaRegister.tsx", import.meta.url);
  const code = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const exports = {},
    sandbox = {
      exports,
      require: (id) => {
        if (id.endsWith(".css"))
          return { default: new Proxy({}, { get: (_, key) => String(key) }) };
        if (id === "next/link")
          return {
            default: ({ children, ...props }) =>
              React.createElement("a", props, children),
          };
        if (id.includes("/Modal")) return { default: () => null };
        return require(id);
      },
    };
  vm.runInNewContext(code, sandbox, { filename: String(filename) });
  function Workspace() {
    const state = exports.useShipperPwa();
    assert.equal(state.ready, false);
    assert.equal(state.online, true);
    assert.equal(state.installed, false);
    assert.equal(state.canInstall, false);
    return React.createElement("main", null, "assigned-delivery-workspace");
  }
  const html = renderToStaticMarkup(
    React.createElement(exports.default, null, React.createElement(Workspace)),
  );
  assert.match(html, /assigned-delivery-workspace/);
  assert.doesNotMatch(
    html,
    /Đang mất kết nối|Cài GreenPlus|Có phiên bản Shipper mới|role="dialog"/,
  );
});

test("Root error renders a Vietnamese recovery document without leaking exception details", () => {
  const filename = new URL("../src/app/global-error.tsx", import.meta.url);
  const code = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    require: (id) =>
      id === "@sentry/nextjs" || id.includes("theme-preference")
        ? {}
        : require(id),
  });
  const html = renderToStaticMarkup(
    React.createElement(exports.default, {
      error: new Error("PRIVATE_INTERNAL_ERROR_MARKER"),
      retry: () => {},
    }),
  );
  assert.match(html, /<html lang="vi">/);
  assert.match(html, /Chưa tải được ứng dụng/);
  assert.match(html, /Thử tải lại/);
  assert.match(html, /href="\/"/);
  assert.doesNotMatch(html, /PRIVATE_INTERNAL_ERROR_MARKER/);
});
