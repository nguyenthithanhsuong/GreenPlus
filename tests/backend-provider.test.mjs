import test from "node:test";
import assert from "node:assert/strict";
import {
  assertApplicationBackend,
  assertSupabaseOnlineBackend,
  selectBackend,
} from "../packages/supabase-shared/src/backend-provider.mjs";

const dockerEnv = {
  GREENPLUS_DOCKER: "true",
  GREENPLUS_CANONICAL_IDENTITY_KEY: "a".repeat(64),
  GREENPLUS_CANONICAL_GATEWAY_KEY: "b".repeat(64),
  GREENPLUS_STORAGE_HTTP_KEY: "c".repeat(64),
  AUTH_HANDOFF_SECRET: "d".repeat(64),
};

test("Docker application config is accepted while Supabase Online access remains blocked", () => {
  assert.equal(selectBackend(dockerEnv), "docker-multitenant");
  assert.equal(assertApplicationBackend(dockerEnv), "docker-multitenant");
  assert.throws(
    () => assertSupabaseOnlineBackend(dockerEnv),
    /Supabase Online data access is disabled/,
  );
  assert.throws(() => assertApplicationBackend({ GREENPLUS_DOCKER: "true" }), /configuration is incomplete/);
  assert.throws(() => assertApplicationBackend({ ...dockerEnv, GREENPLUS_DOCKER_CONTAINER: "true" }), /container-only/);
});

test("Supabase Online remains available when explicitly selected", () => {
  assert.equal(
    assertSupabaseOnlineBackend({ GREENPLUS_DOCKER: "false" }),
    "supabase-online",
  );
});

test("legacy Docker flag is supported only when it agrees with the canonical setting", () => {
  assert.equal(selectBackend({ GreenPlus_Docker: "true" }), "docker-multitenant");
  assert.equal(selectBackend({ GREENPLUS_DOCKER: "false", GreenPlus_Docker: "false" }), "supabase-online");
  assert.throws(
    () => selectBackend({ GREENPLUS_DOCKER: "true", GreenPlus_Docker: "false" }),
    /conflicts with legacy/,
  );
});
