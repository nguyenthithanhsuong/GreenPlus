import test from "node:test";
import assert from "node:assert/strict";
import {
  parseOrderCode,
  cameraErrorMessage,
} from "../src/lib/scan-helpers.mjs";
test("full code and legacy GreenPlus QR prefixes retain exact identity", () => {
  const id = "aae9db3d-6814-4c5a-905e-a052d2cca043";
  for (const value of [
    id,
    ` ${id} `,
    `greenplus://${id}`,
    `GREENPLUS:${id}`,
    `greenplus:/${id}`,
  ])
    assert.equal(parseOrderCode(value), id);
  assert.equal(parseOrderCode("GP_legacy-123"), "GP_legacy-123");
});
test("QR content cannot be treated as a URL, partial match, markup or executable input", () => {
  for (const value of [
    null,
    "",
    "   ",
    "https://example.com/order/123",
    "javascript:alert(1)",
    "<b>123</b>",
    "abc def",
    "123?store=other",
    "x".repeat(129),
  ])
    assert.equal(parseOrderCode(value), null);
});
test("camera errors offer an actionable alternative", () => {
  assert.match(cameraErrorMessage({ name: "NotAllowedError" }), /cấp quyền/);
  assert.match(
    cameraErrorMessage({ name: "NotFoundError" }),
    /Không tìm thấy camera/,
  );
  assert.match(cameraErrorMessage({ name: "NotReadableError" }), /đang bận/);
  assert.match(cameraErrorMessage(null), /nhập mã/);
});
