import test from "node:test";
import assert from "node:assert/strict";
import {
  assertApplicationBackend,
  assertSupabaseOnlineBackend,
  selectBackend,
} from "../packages/supabase-shared/src/backend-provider.mjs";
import { createCanonicalIdentityFetch } from "../packages/supabase-shared/src/canonical-client.mjs";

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
  assert.throws(() => assertApplicationBackend({ ...dockerEnv, GREENPLUS_DOCKER_CONTAINER: "true" }), /private canonical-gateway/);
});

test("container transport uses the fixed private gateway and requires its identity credential", async () => {
  const env = {
    ...dockerEnv,
    GREENPLUS_DOCKER_CONTAINER: "true",
    GREENPLUS_CANONICAL_GATEWAY_URL: "http://canonical-gateway:4200",
  };
  assert.equal(assertApplicationBackend(env), "docker-multitenant");
  const send = createCanonicalIdentityFetch(env, async (url, init) => {
    assert.equal(url, "http://canonical-gateway:4200/v1/identity/rest/v1/stores?select=store_id");
    assert.equal(init.headers.get("x-greenplus-identity-key"), dockerEnv.GREENPLUS_CANONICAL_IDENTITY_KEY);
    assert.equal(init.headers.has("authorization"), false);
    assert.equal(init.redirect, "error");
    return Response.json([]);
  });
  await send("http://127.0.0.1:4200/rest/v1/stores?select=store_id", { headers: { Authorization: "Bearer ignored" } });
  for (const host of ["http://127.0.0.1:4200", "http://canonical-gateway:4100", "http://canonical-gateway:4200/other", "https://foreign.example"]) {
    assert.throws(() => createCanonicalIdentityFetch({ ...env, GREENPLUS_CANONICAL_GATEWAY_URL: host }), /private canonical-gateway/);
  }
  assert.throws(() => createCanonicalIdentityFetch({ ...env, GREENPLUS_CANONICAL_IDENTITY_KEY: "" }), /Missing canonical identity credential/);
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
