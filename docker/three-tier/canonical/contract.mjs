import { TENANT_TABLES, TENANT_WRITABLE_FIELDS } from '../../../packages/tenant-routing/tenant-schema.mjs';
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const READ_TABLES = Object.freeze(Object.keys(TENANT_TABLES));
export const WRITE_TABLES = Object.freeze(Object.keys(TENANT_WRITABLE_FIELDS));
export const TARGETS = Object.freeze({
  shared: Object.freeze({service:'full-shared-db',db:'greenplus_full_shared',rest:'canonical-shared-rest',schemas:['public','pro_a','pro_b']}),
  enterprise_a: Object.freeze({service:'full-enterprise-a-db',db:'greenplus_full_enterprise_a',rest:'canonical-enterprise-a-rest',schemas:['public']}),
  enterprise_b: Object.freeze({service:'full-enterprise-b-db',db:'greenplus_full_enterprise_b',rest:'canonical-enterprise-b-rest',schemas:['public']}),
});
export function dynamicTarget(storeId,tier) {
  if(!UUID.test(storeId??'') || storeId!==storeId.toLowerCase() || !['pro','enterprise'].includes(tier)) throw Error('Invalid dynamic tenant');
  const id=storeId.replaceAll('-',''),slot=`${tier}_${id}`;
  const rest=`gp-canonical-rest-${tier}-${id}`;
  return Object.freeze({slot, databaseKey:tier==='pro'?'shared':slot, schema:tier==='pro'?slot:'public',
    service:tier==='pro'?'greenplus-three-tier-full-shared-db-1':`gp-canonical-db-enterprise-${id}`,
    db:tier==='pro'?TARGETS.shared.db:'greenplus_tenant',rest});
}
export function validScope(databaseKey,schema) {
  return Object.hasOwn(TARGETS,databaseKey) && TARGETS[databaseKey].schemas.includes(schema) ||
    databaseKey==='shared' && /^pro_[a-f0-9]{32}$/.test(schema) ||
    /^enterprise_[a-f0-9]{32}$/.test(databaseKey) && schema==='public';
}
export function canonicalRoute(record, storeId) {
  if(!UUID.test(storeId??'') || !record || record.store_id!==storeId || record.status!=='ACTIVE') throw Error('Tenant not active in canonical catalog');
  let databaseKey, schema;
  if(record.tier==='regular' && record.slot==='shared'){databaseKey='shared';schema='public';}
  else if(record.tier==='pro' && ['pro_a','pro_b'].includes(record.slot)){databaseKey='shared';schema=record.slot;}
  else if(record.tier==='enterprise' && ['enterprise_a','enterprise_b'].includes(record.slot)){databaseKey=record.slot;schema='public';}
  else if(['pro','enterprise'].includes(record.tier)) {
    const dynamic=dynamicTarget(storeId,record.tier);
    if(record.slot!==dynamic.slot)throw Error('Canonical tenant scope not provisioned');
    return Object.freeze({storeId,tier:record.tier,kind:'postgrest',databaseKey:dynamic.databaseKey,schema:dynamic.schema,url:`http://${dynamic.rest}:3000/`});
  } else throw Error('Canonical tenant scope not provisioned');
  const target=TARGETS[databaseKey];
  return Object.freeze({storeId,tier:record.tier,kind:'postgrest',databaseKey,schema,url:`http://${target.rest}:3000/`});
}
