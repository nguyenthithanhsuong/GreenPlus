import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dynamicMigrationPlan} from '../scripts/three-tier-full-schema.mjs';
import {dynamicPendingMigrationSql} from '../scripts/three-tier-canonical-dynamic.mjs';
import {businessSql} from '../docker/three-tier/canonical/business.mjs';
import {verifyImmutableBaseline,inventoryMigrations} from '../scripts/ci/migration-safety.mjs';

test('dynamic existing scope upgrades only exact pinned prefix; no historical rewrite',()=>{
  for(const schema of ['gp_control','pro_00000000000040008000000000000001','public']){
    const plan=dynamicMigrationPlan(schema);
    const history=plan.slice(0,26).map(m=>m.name+'|'+m.sha256).join('\n');
    const pending=dynamicPendingMigrationSql(schema,history,plan);
    assert.match(pending,/BEGIN;/);
    assert.match(pending,/Dynamic history changed; retry/);
    assert.match(pending,/gp_cancel_reserved_order/);
    assert.match(pending,/0027_atomic_order_cancellation\.sql/);
    assert.match(pending,/0028_routed_checkout\.sql/);
    assert.match(pending,/COMMIT;$/);
    assert.doesNotMatch(pending,/CREATE TABLE IF NOT EXISTS ".*"\."orders"/);
    assert.throws(()=>dynamicPendingMigrationSql(schema,history.replace(/[0-9a-f]{64}/,'f'.repeat(64)),plan),/history drift/);
    assert.throws(()=>dynamicPendingMigrationSql(schema,'',plan),/history drift/);
    assert.equal(dynamicPendingMigrationSql(schema,plan.map(m=>m.name+'|'+m.sha256).join('\n'),plan),'');
  }
  assert.equal(verifyImmutableBaseline(inventoryMigrations()),true);
});

test('atomic cancellation migration is manual, locks rows, releases reservations and denies direct public RPCs',()=>{
  const sql=readFileSync(new URL('../supabase/migrations/0027_atomic_order_cancellation.sql',import.meta.url),'utf8');
  assert.match(sql,/FOR UPDATE/);
  assert.match(sql,/checkout_requests WHERE order_id=o.order_id AND store_id=p_store AND user_id=o.user_id/);
  assert.match(sql,/quantity_available=coalesce\(quantity_available,0\)\+line.quantity/);
  assert.match(sql,/quantity_reserved=quantity_reserved-line.quantity/);
  assert.match(sql,/IF changed<>1 THEN/);
  assert.match(sql,/REVOKE ALL ON FUNCTION .* FROM PUBLIC,anon,authenticated/);
  assert.match(sql,/GRANT EXECUTE ON FUNCTION .* TO service_role/);
  assert.ok(inventoryMigrations().at(-1).autoSafe===false);
  const canonical=businessSql('shared','public');
  assert.match(canonical,/gp_cancel_reserved_order\(p_order,\(c->>'store_id'\)::uuid,NULL,p_note,true\)/);
});
