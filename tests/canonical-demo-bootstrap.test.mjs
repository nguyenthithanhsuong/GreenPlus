import test from "node:test";
import assert from "node:assert/strict";
import {
  businessSql,
  identitySql,
  newDemoCredentials,
} from "../scripts/three-tier-canonical-demo.mjs";

test("demo bootstrap scopes each tier and identity records to Docker tenant IDs", () => {
  const credentials = newDemoCredentials();
  const hashes = Object.fromEntries([
    credentials.admin,
    credentials.customer,
    ...Object.values(credentials.tenants).flatMap((tenant) => [tenant.manager, tenant.shipper]),
  ].map((user) => [user.userId, `pbkdf2$210000$${"a".repeat(32)}$${"b".repeat(128)}`]));

  const identity = identitySql(credentials, hashes);
  assert.match(identity, /INSERT INTO gp_control\.platform_admins/);
  assert.match(identity, /INSERT INTO gp_control\.gp_customer_addresses/);
  assert.match(identity, new RegExp(credentials.tenants.regular.storeId));
  assert.match(identity, new RegExp(credentials.tenants.pro.storeId));
  assert.match(identity, new RegExp(credentials.tenants.enterprise.storeId));
  assert.doesNotMatch(identity, /SUPABASE_SERVICE_ROLE_KEY|CANONICAL_IDENTITY_KEY/);

  for (const tier of ["regular", "pro", "enterprise"]) {
    const sql = businessSql(tier, credentials.tenants[tier], credentials, hashes);
    assert.match(sql, /INSERT INTO .*\.stores/);
    assert.match(sql, /INSERT INTO .*\.cart_items/);
    assert.match(sql, new RegExp(credentials.tenants[tier].storeId));
    for (const otherTier of ["regular", "pro", "enterprise"].filter((value) => value !== tier))
      assert.doesNotMatch(sql, new RegExp(credentials.tenants[otherTier].storeId));
  }
});
