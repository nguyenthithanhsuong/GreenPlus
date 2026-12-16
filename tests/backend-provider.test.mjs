import test from "node:test";
import assert from "node:assert/strict";
import {
  assertApplicationBackend,
  assertSupabaseOnlineBackend,
  selectBackend,
} from "../packages/supabase-shared/src/backend-provider.mjs";

test("Supabase Online data access is rejected in Docker mode", () => {
  assert.equal(selectBackend({ GREENPLUS_DOCKER: "true" }), "docker-multitenant");
  assert.throws(
    () => assertSupabaseOnlineBackend({ GREENPLUS_DOCKER: "true" }),
    /Supabase Online data access is disabled/,
  );
  assert.throws(
    () => assertApplicationBackend({ GREENPLUS_DOCKER: "true" }),
    /full portal parity is not certified/,
  );
});

test("Supabase Online remains available when explicitly selected", () => {
  assert.equal(
    assertSupabaseOnlineBackend({ GREENPLUS_DOCKER: "false" }),
    "supabase-online",
  );
});
