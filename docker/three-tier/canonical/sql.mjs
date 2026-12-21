/** Docker-only permissions; canonical Supabase migration files remain immutable. */
import { businessSql,BUSINESS_ROLE } from './business.mjs';
import { PORTAL_ROLE, portalSql } from './portal.mjs';
import { realtimeSql } from './realtime.mjs';
import { READ_TABLES, WRITE_TABLES, TARGETS, UUID, validScope } from './contract.mjs';
const literal=s=>`'${String(s).replaceAll("'","''")}'`;
const identifier=s=>{if(!/^[a-z_][a-z0-9_]*$/.test(s))throw Error('Invalid identifier');return `"${s}"`;};
export const roles=['greenplus_canonical_anon','greenplus_canonical_read','greenplus_canonical_write'];
function roleSql(name,login=false){return `DO $role$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname=${literal(name)}) THEN CREATE ROLE ${identifier(name)}; END IF; END $role$;\nALTER ROLE ${identifier(name)} ${login?'LOGIN':'NOLOGIN'} NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;`;}
export function catalogSql(){return `BEGIN;
${roleSql('greenplus_canonical_catalog',true)}
${roleSql('greenplus_canonical_catalog_reader')}
${roleSql('greenplus_canonical_catalog_writer')}
ALTER ROLE greenplus_canonical_catalog PASSWORD :'rest_password';
GRANT greenplus_canonical_catalog_reader,greenplus_canonical_catalog_writer TO greenplus_canonical_catalog;
CREATE SCHEMA IF NOT EXISTS canonical_catalog;
REVOKE ALL ON SCHEMA canonical_catalog FROM PUBLIC;
CREATE TABLE IF NOT EXISTS canonical_catalog.tenant_registry (
  store_id uuid PRIMARY KEY,
  tier text NOT NULL CHECK(tier IN ('regular','pro','enterprise')),
  slot text NOT NULL,
  status text NOT NULL,
  bound_at timestamptz NOT NULL DEFAULT now()
);
-- Upgrade the previous fixed-slot contract transactionally; retain all existing bindings.
ALTER TABLE canonical_catalog.tenant_registry DROP CONSTRAINT IF EXISTS tenant_registry_check;
ALTER TABLE canonical_catalog.tenant_registry DROP CONSTRAINT IF EXISTS tenant_registry_status_check;
ALTER TABLE canonical_catalog.tenant_registry DROP CONSTRAINT IF EXISTS gp_canonical_slot_check;
ALTER TABLE canonical_catalog.tenant_registry DROP CONSTRAINT IF EXISTS gp_canonical_status_check;
ALTER TABLE canonical_catalog.tenant_registry ADD CONSTRAINT gp_canonical_status_check CHECK(status IN ('PROVISIONED','ACTIVE','SUSPENDED'));
ALTER TABLE canonical_catalog.tenant_registry ADD CONSTRAINT gp_canonical_slot_check CHECK (
  (tier='regular' AND slot='shared') OR
  (tier='pro' AND (slot IN ('pro_a','pro_b') OR slot='pro_'||replace(store_id::text,'-',''))) OR
  (tier='enterprise' AND (slot IN ('enterprise_a','enterprise_b') OR slot='enterprise_'||replace(store_id::text,'-','')))
);
CREATE UNIQUE INDEX IF NOT EXISTS canonical_exclusive_slot ON canonical_catalog.tenant_registry(slot) WHERE tier <> 'regular';
DROP FUNCTION IF EXISTS canonical_catalog.gp_catalog_sync_store(uuid, text);
CREATE OR REPLACE FUNCTION canonical_catalog.gp_catalog_sync_store(p_store uuid, p_status text, p_tier text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  v_state text; v_row jsonb; v_deleted boolean := false;
BEGIN
  IF v_claims IS NULL OR v_claims->>'role' IS DISTINCT FROM 'greenplus_canonical_catalog_writer' THEN
    RAISE EXCEPTION 'Unauthorized catalog write' USING ERRCODE = '42501';
  END IF;
  IF p_store IS NULL THEN RAISE EXCEPTION 'store_id is required' USING ERRCODE = '22023'; END IF;
  IF p_status = 'DELETED' THEN
    DELETE FROM canonical_catalog.tenant_registry WHERE store_id = p_store AND tier = 'regular' AND slot = 'shared';
    v_deleted := FOUND;
    IF NOT v_deleted THEN
      UPDATE canonical_catalog.tenant_registry SET status = 'SUSPENDED' WHERE store_id = p_store AND tier IN ('pro', 'enterprise');
    END IF;
    RETURN jsonb_build_object('deleted', v_deleted);
  END IF;
  v_state := CASE WHEN p_status = 'active' THEN 'ACTIVE' ELSE 'SUSPENDED' END;
  IF p_tier = 'regular' THEN
    INSERT INTO canonical_catalog.tenant_registry(store_id, tier, slot, status)
    VALUES (p_store, 'regular', 'shared', v_state)
    ON CONFLICT (store_id) DO UPDATE SET status = EXCLUDED.status WHERE canonical_catalog.tenant_registry.tier = 'regular';
  ELSE
    UPDATE canonical_catalog.tenant_registry SET status = v_state WHERE store_id = p_store AND status <> 'PROVISIONED';
  END IF;
  SELECT to_jsonb(r) INTO v_row FROM canonical_catalog.tenant_registry r WHERE r.store_id = p_store;
  RETURN coalesce(v_row, jsonb_build_object('store_id', p_store, 'unregistered', true));
END $fn$;
REVOKE ALL ON ALL TABLES IN SCHEMA canonical_catalog FROM PUBLIC,greenplus_canonical_catalog,greenplus_canonical_catalog_reader,greenplus_canonical_catalog_writer;
REVOKE ALL ON FUNCTION canonical_catalog.gp_catalog_sync_store(uuid, text, text) FROM PUBLIC,greenplus_canonical_catalog,greenplus_canonical_catalog_reader,greenplus_canonical_catalog_writer;
GRANT USAGE ON SCHEMA canonical_catalog TO greenplus_canonical_catalog_reader,greenplus_canonical_catalog_writer;
GRANT SELECT ON canonical_catalog.tenant_registry TO greenplus_canonical_catalog_reader;
GRANT EXECUTE ON FUNCTION canonical_catalog.gp_catalog_sync_store(uuid, text, text) TO greenplus_canonical_catalog_writer;
NOTIFY pgrst, 'reload schema';
COMMIT;`;}
export function dataSql(databaseKey, scopes=TARGETS[databaseKey]?.schemas){
  if(!Array.isArray(scopes)||!scopes.length||scopes.some(schema=>!validScope(databaseKey,schema)))throw Error('Unknown target');
  const claims=`(nullif(current_setting('request.jwt.claims',true),'')::jsonb)`;
  const policy=(schema)=>`store_id::text = ${claims}->>'store_id' AND ${claims}->>'schema' = ${literal(schema)} AND ${claims}->>'database_key' = ${literal(databaseKey)}`;
  return `BEGIN;
${roleSql('greenplus_canonical_rest',true)}
${[...roles,BUSINESS_ROLE,PORTAL_ROLE].map(r=>roleSql(r)).join('\n')}
ALTER ROLE greenplus_canonical_rest PASSWORD :'rest_password';
GRANT ${[...roles,BUSINESS_ROLE,PORTAL_ROLE].join(',')} TO greenplus_canonical_rest;
GRANT USAGE ON SCHEMA extensions TO greenplus_canonical_read,greenplus_canonical_write,${PORTAL_ROLE};
${scopes.map(schema=>{
    const q=identifier(schema), condition=policy(schema);
    return `REVOKE ALL ON SCHEMA ${q} FROM PUBLIC,${roles.join(',')},greenplus_canonical_rest,${PORTAL_ROLE};
GRANT USAGE ON SCHEMA ${q} TO greenplus_canonical_read,greenplus_canonical_write,${BUSINESS_ROLE},${PORTAL_ROLE};
REVOKE ALL ON ALL TABLES IN SCHEMA ${q} FROM ${BUSINESS_ROLE};
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA ${q} FROM ${BUSINESS_ROLE};
REVOKE ALL ON ALL TABLES IN SCHEMA ${q} FROM PUBLIC,${roles.join(',')},greenplus_canonical_rest,${PORTAL_ROLE};
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA ${q} FROM PUBLIC,${roles.join(',')},greenplus_canonical_rest,${PORTAL_ROLE};
${['stores',...READ_TABLES].map(table=>{
      const relation=`${q}.${identifier(table)}`;
      // The signed store, database and schema must all match. A restrictive
      // policy also constrains any permissive PUBLIC policy present in source.
      const writeCondition=table==='products'?`(${condition}) AND (category_id IS NULL OR EXISTS (SELECT 1 FROM ${q}.categories c WHERE c.category_id = ${relation}.category_id AND c.store_id = ${relation}.store_id))`:condition;
      return `ALTER TABLE ${relation} ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS gp_canonical_scope ON ${relation};
CREATE POLICY gp_canonical_scope ON ${relation} AS RESTRICTIVE FOR ALL TO greenplus_canonical_read,greenplus_canonical_write USING (${condition}) WITH CHECK (${writeCondition});
DROP POLICY IF EXISTS gp_canonical_select ON ${relation};
CREATE POLICY gp_canonical_select ON ${relation} FOR SELECT TO greenplus_canonical_read,greenplus_canonical_write USING (${condition});
${table==='stores'?`GRANT SELECT(store_id,status) ON ${relation} TO greenplus_canonical_read,greenplus_canonical_write;`:`GRANT SELECT ON ${relation} TO greenplus_canonical_read,greenplus_canonical_write;`}
${WRITE_TABLES.includes(table)?`DROP POLICY IF EXISTS gp_canonical_write ON ${relation};
CREATE POLICY gp_canonical_write ON ${relation} FOR ALL TO greenplus_canonical_write USING (${condition}) WITH CHECK (${writeCondition});
GRANT INSERT,UPDATE,DELETE ON ${relation} TO greenplus_canonical_write;`:''}`;
    }).join('\n')}
${realtimeSql(databaseKey,schema)}
${businessSql(databaseKey,schema)}
${portalSql(databaseKey,schema)}
GRANT EXECUTE ON FUNCTION ${q}.gp_cleanup_live_positions(uuid),${q}.gp_seed_ai_jobs(uuid),
 ${q}.gp_claim_ai_job(uuid),${q}.gp_finish_ai_job(uuid,uuid,uuid,jsonb,boolean),${q}.gp_retry_ai_job(uuid,uuid) TO greenplus_canonical_write;`;
  }).join('\n')}
NOTIFY pgrst, 'reload schema';
COMMIT;`;
}
/** Transactional synthetic test, never commits fixtures. Tests actual DB RLS, not only source text. */
export function smokeSql(databaseKey,schema,ids){
  if(!validScope(databaseKey,schema)||!Array.isArray(ids)||ids.length!==8||ids.some(id=>!UUID.test(id))||new Set(ids).size!==8)throw Error('Invalid smoke target');
  const q=identifier(schema),[role,userA,userB,storeA,storeB,categoryA,categoryB,productA]=ids.map(literal);
  const claim=(store,db=databaseKey,sc=schema)=>literal(JSON.stringify({store_id:store.replaceAll("'",''),database_key:db,schema:sc}));
  return `BEGIN;
INSERT INTO ${q}.roles(role_id,role_name,is_manager,is_admin,is_shipper,is_employee,is_customer) VALUES (${role},${literal('gp-test-'+ids[0].slice(0,8))},true,false,false,false,false);
INSERT INTO ${q}.users(user_id,role_id,name,email,password,status) VALUES (${userA},${role},'Canonical Probe A',${literal(ids[1]+'@invalid.test')},'disabled-fixture','active'),(${userB},${role},'Canonical Probe B',${literal(ids[2]+'@invalid.test')},'disabled-fixture','active');
INSERT INTO ${q}.stores(store_id,name,address,manager_id,status) VALUES (${storeA},'Canonical Probe A','TEST',${userA},'active'),(${storeB},'Canonical Probe B','TEST',${userB},'active');
INSERT INTO ${q}.categories(category_id,store_id,name) VALUES (${categoryA},${storeA},'Canonical Probe A'),(${categoryB},${storeB},'Canonical Probe B');
SET LOCAL ROLE greenplus_canonical_read;
SELECT set_config('request.jwt.claims',${claim(storeA)},true);
DO $test$ BEGIN
 IF (SELECT count(*) FROM ${q}.categories WHERE category_id IN (${categoryA},${categoryB})) <> 1 THEN RAISE EXCEPTION 'RLS read isolation failed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM ${q}.categories WHERE category_id=${categoryA}) THEN RAISE EXCEPTION 'Own tenant read denied'; END IF;
 IF has_table_privilege(current_user,${literal(schema+'.categories')},'INSERT') THEN RAISE EXCEPTION 'Read role can insert'; END IF;
 IF has_function_privilege(current_user,${literal(schema+'.checkout_cart(uuid,uuid,text,text,numeric,text,text)')},'EXECUTE') THEN RAISE EXCEPTION 'Unexpected RPC grant'; END IF;
END $test$;
SELECT set_config('request.jwt.claims',${claim(storeA,'wrong',schema)},true);
DO $test$ BEGIN IF EXISTS(SELECT 1 FROM ${q}.categories) THEN RAISE EXCEPTION 'Wrong database claim allowed'; END IF; END $test$;
SELECT set_config('request.jwt.claims',${claim(storeA,databaseKey,'wrong')},true);
DO $test$ BEGIN IF EXISTS(SELECT 1 FROM ${q}.categories) THEN RAISE EXCEPTION 'Wrong schema claim allowed'; END IF; END $test$;
SELECT set_config('request.jwt.claims','',true);
DO $test$ BEGIN IF EXISTS(SELECT 1 FROM ${q}.categories) THEN RAISE EXCEPTION 'Missing claims allowed'; END IF; END $test$;
RESET ROLE;
SET LOCAL ROLE greenplus_canonical_write;
SELECT set_config('request.jwt.claims',${claim(storeA)},true);
INSERT INTO ${q}.products(product_id,store_id,category_id,name,unit) VALUES (${productA},${storeA},${categoryA},'Canonical Probe','unit');
UPDATE ${q}.products SET name='Canonical Probe Updated' WHERE product_id=${productA};
DO $test$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM ${q}.products WHERE product_id=${productA} AND name='Canonical Probe Updated') THEN RAISE EXCEPTION 'Own update failed'; END IF;
 BEGIN UPDATE ${q}.products SET store_id=${storeB} WHERE product_id=${productA}; RAISE EXCEPTION 'Cross-store update allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE ${q}.products SET category_id=${categoryB} WHERE product_id=${productA}; RAISE EXCEPTION 'Cross-store category allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO ${q}.categories(store_id,name) VALUES (${storeB},'Cross store'); RAISE EXCEPTION 'Cross-store insert allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 DELETE FROM ${q}.categories WHERE category_id=${categoryB}; IF FOUND THEN RAISE EXCEPTION 'Cross-store delete allowed'; END IF;
END $test$;
DELETE FROM ${q}.products WHERE product_id=${productA};
RESET ROLE;
DO $test$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM ${q}.gp_canonical_outbox WHERE entity='products' AND entity_id=${productA} AND store_id=${storeA} AND operation='INSERT') THEN RAISE EXCEPTION 'Transactional outbox insert missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM ${q}.gp_canonical_outbox WHERE entity='products' AND entity_id=${productA} AND store_id=${storeA} AND operation='DELETE') THEN RAISE EXCEPTION 'Transactional outbox delete missing'; END IF;
 IF has_table_privilege('${BUSINESS_ROLE}',${literal(schema+'.orders')},'SELECT') OR has_function_privilege('${BUSINESS_ROLE}',${literal(schema+'.checkout_cart(uuid,uuid,text,text,numeric,text,text)')},'EXECUTE') OR NOT has_function_privilege('${BUSINESS_ROLE}',${literal(schema+'.gp_canonical_checkout(text,text,numeric,text,numeric,numeric)')},'EXECUTE') THEN RAISE EXCEPTION 'Business role grants incorrect'; END IF;
END $test$;
SET LOCAL ROLE ${BUSINESS_ROLE};
SELECT set_config('request.jwt.claims',${literal(JSON.stringify({role:BUSINESS_ROLE,store_id:ids[3],user_id:ids[1],portal:'client',database_key:databaseKey,schema}))},true);
DO $test$ BEGIN
 IF ${q}.gp_canonical_shipping() IS NULL THEN RAISE EXCEPTION 'Own shipping config unavailable'; END IF;
 BEGIN PERFORM ${q}.gp_canonical_availability(true); RAISE EXCEPTION 'Wrong portal accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM ${q}.categories WHERE category_id=${categoryB}) THEN RAISE EXCEPTION 'Other tenant changed'; END IF;
 IF has_table_privilege('greenplus_canonical_anon',${literal(schema+'.categories')},'SELECT') THEN RAISE EXCEPTION 'Anonymous read granted'; END IF;
 IF pg_has_role('greenplus_canonical_rest','service_role','MEMBER') THEN RAISE EXCEPTION 'Service role inheritance'; END IF;
END $test$;
ROLLBACK;`;
}
