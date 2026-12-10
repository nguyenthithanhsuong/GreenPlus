import { TENANT_TABLES, TENANT_WRITABLE_FIELDS } from '../../../packages/tenant-routing/tenant-schema.mjs';
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const READ_TABLES = Object.freeze(Object.keys(TENANT_TABLES));
export const WRITE_TABLES = Object.freeze(Object.keys(TENANT_WRITABLE_FIELDS));
export const TARGETS = Object.freeze({
  shared: Object.freeze({service:'full-shared-db',db:'greenplus_full_shared',rest:'canonical-shared-rest',schemas:['public','pro_a','pro_b']}),
  enterprise_a: Object.freeze({service:'full-enterprise-a-db',db:'greenplus_full_enterprise_a',rest:'canonical-enterprise-a-rest',schemas:['public']}),
  enterprise_b: Object.freeze({service:'full-enterprise-b-db',db:'greenplus_full_enterprise_b',rest:'canonical-enterprise-b-rest',schemas:['public']}),
});
export function canonicalRoute(record, storeId) {
  if(!UUID.test(storeId??'') || !record || record.store_id!==storeId || record.status!=='ACTIVE') throw Error('Tenant not active in canonical catalog');
  let databaseKey, schema;
  if(record.tier==='regular' && record.slot==='shared'){databaseKey='shared';schema='public';}
  else if(record.tier==='pro' && ['pro_a','pro_b'].includes(record.slot)){databaseKey='shared';schema=record.slot;}
  else if(record.tier==='enterprise' && ['enterprise_a','enterprise_b'].includes(record.slot)){databaseKey=record.slot;schema='public';}
  else throw Error('Canonical tenant scope not provisioned');
  const target=TARGETS[databaseKey];
  return Object.freeze({storeId,tier:record.tier,kind:'postgrest',databaseKey,schema,url:`http://${target.rest}:3000/`});
}
