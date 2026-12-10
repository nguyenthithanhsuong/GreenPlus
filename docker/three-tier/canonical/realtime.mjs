/** Transactional, tenant-scoped invalidation events. No raw row data or PII. */
import { validScope, UUID } from './contract.mjs';
const literal=s=>`'${String(s).replaceAll("'","''")}'`;
export const EVENT_TABLES=Object.freeze({orders:'order_id',inventory:'inventory_id',deliveries:'delivery_id',products:'product_id',categories:'category_id',payments:'payment_id'});
export function realtimeSql(databaseKey,schema){
 if(!validScope(databaseKey,schema))throw Error('Invalid event scope');const q=`"${schema}"`;
 const claims="nullif(current_setting('request.jwt.claims',true),'')::jsonb";
 return `
CREATE TABLE IF NOT EXISTS ${q}.gp_canonical_outbox (
 event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 transaction_id xid8 NOT NULL DEFAULT pg_current_xact_id(),
 store_id uuid NOT NULL, entity text NOT NULL, entity_id uuid NOT NULL,
 operation text NOT NULL CHECK(operation IN ('INSERT','UPDATE','DELETE')),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS gp_canonical_outbox_cursor_idx ON ${q}.gp_canonical_outbox(store_id,transaction_id,event_id);
ALTER TABLE ${q}.gp_canonical_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ${q}.gp_canonical_outbox FROM PUBLIC,anon,authenticated,service_role,greenplus_canonical_anon,greenplus_canonical_read,greenplus_canonical_write;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_enqueue() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $gp$
DECLARE row_data jsonb;
BEGIN
 IF TG_OP='DELETE' THEN row_data:=to_jsonb(OLD); ELSE row_data:=to_jsonb(NEW); END IF;
 IF row_data->>'store_id' IS NULL THEN RETURN NULL; END IF;
 INSERT INTO ${q}.gp_canonical_outbox(store_id,entity,entity_id,operation)
 VALUES((row_data->>'store_id')::uuid,TG_TABLE_NAME,(row_data->>TG_ARGV[0])::uuid,TG_OP);
 RETURN NULL;
END $gp$;
REVOKE ALL ON FUNCTION ${q}.gp_canonical_enqueue() FROM PUBLIC,anon,authenticated,service_role,greenplus_canonical_anon,greenplus_canonical_read,greenplus_canonical_write;
${Object.entries(EVENT_TABLES).map(([table,id])=>`DROP TRIGGER IF EXISTS gp_canonical_event ON ${q}."${table}";\nCREATE TRIGGER gp_canonical_event AFTER INSERT OR UPDATE OR DELETE ON ${q}."${table}" FOR EACH ROW EXECUTE FUNCTION ${q}.gp_canonical_enqueue(${literal(id)});`).join('\n')}
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_events(p_after_tx text,p_after_id text,p_limit integer)
RETURNS TABLE(transaction_id text,event_id text,store_id uuid,entity text,entity_id uuid,operation text,occurred_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $gp$
DECLARE c jsonb := ${claims};
BEGIN
 IF c IS NULL OR c->>'schema' IS DISTINCT FROM ${literal(schema)} OR c->>'database_key' IS DISTINCT FROM ${literal(databaseKey)} OR coalesce(c->>'store_id','') !~ '^[0-9a-f-]{36}$' THEN RAISE EXCEPTION 'Invalid scope' USING ERRCODE='42501'; END IF;
 IF p_after_tx IS NULL OR p_after_tx !~ '^[0-9]{1,20}$' OR p_after_id IS NULL OR p_after_id !~ '^[0-9]{1,19}$' OR p_limit IS NULL OR p_limit<1 OR p_limit>200 THEN RAISE EXCEPTION 'Invalid cursor' USING ERRCODE='22023'; END IF;
 -- A sequence alone can skip a late-committing transaction. The safe snapshot
 -- horizon excludes all transaction IDs that might still commit in the future.
 RETURN QUERY SELECT o.transaction_id::text,o.event_id::text,o.store_id,o.entity,o.entity_id,o.operation,o.occurred_at
 FROM ${q}.gp_canonical_outbox o WHERE o.store_id=(c->>'store_id')::uuid
 AND o.transaction_id < pg_snapshot_xmin(pg_current_snapshot())
 AND (o.transaction_id,o.event_id) > (p_after_tx::xid8,p_after_id::bigint)
 ORDER BY o.transaction_id,o.event_id LIMIT p_limit;
END $gp$;
REVOKE ALL ON FUNCTION ${q}.gp_canonical_events(text,text,integer) FROM PUBLIC,anon,authenticated,service_role,greenplus_canonical_anon,greenplus_canonical_read,greenplus_canonical_write;
GRANT EXECUTE ON FUNCTION ${q}.gp_canonical_events(text,text,integer) TO greenplus_canonical_read;
CREATE OR REPLACE FUNCTION ${q}.gp_canonical_event_head() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $gp$
DECLARE c jsonb := ${claims}; result jsonb;
BEGIN
 IF c IS NULL OR c->>'schema' IS DISTINCT FROM ${literal(schema)} OR c->>'database_key' IS DISTINCT FROM ${literal(databaseKey)} OR coalesce(c->>'store_id','') !~ '^[0-9a-f-]{36}$' THEN RAISE EXCEPTION 'Invalid scope' USING ERRCODE='42501'; END IF;
 SELECT jsonb_build_object('after_tx',o.transaction_id::text,'after_id',o.event_id::text) INTO result FROM ${q}.gp_canonical_outbox o
 WHERE o.store_id=(c->>'store_id')::uuid AND o.transaction_id < pg_snapshot_xmin(pg_current_snapshot())
 ORDER BY o.transaction_id DESC,o.event_id DESC LIMIT 1;
 RETURN coalesce(result,jsonb_build_object('after_tx','0','after_id','0'));
END $gp$;
REVOKE ALL ON FUNCTION ${q}.gp_canonical_event_head() FROM PUBLIC,anon,authenticated,service_role,greenplus_canonical_anon,greenplus_canonical_read,greenplus_canonical_write;
GRANT EXECUTE ON FUNCTION ${q}.gp_canonical_event_head() TO greenplus_canonical_read;
`;
}
export function eventCursor(params){
 const entries=[...params];if(entries.some(([k])=>!['after_tx','after_id','limit'].includes(k))||new Set(entries.map(x=>x[0])).size!==entries.length)throw Error('Invalid event cursor');
 const tx=params.get('after_tx')??'0',id=params.get('after_id')??'0',limit=params.get('limit')??'100';
 if(!/^\d{1,20}$/.test(tx)||!/^\d{1,19}$/.test(id)||!/^\d{1,3}$/.test(limit)||BigInt(tx)>18446744073709551615n||BigInt(id)>9223372036854775807n||Number(limit)<1||Number(limit)>200)throw Error('Invalid event cursor');
 return {p_after_tx:String(BigInt(tx)),p_after_id:String(BigInt(id)),p_limit:Number(limit)};
}
export function validateEvents(rows,store,cursor){
 if(!Array.isArray(rows)||rows.length>cursor.p_limit)throw Error('Invalid event response');let tx=BigInt(cursor.p_after_tx),id=BigInt(cursor.p_after_id);
 for(const r of rows){if(r.store_id!==store||!Object.hasOwn(EVENT_TABLES,r.entity)||!UUID.test(r.entity_id??'')||!['INSERT','UPDATE','DELETE'].includes(r.operation)||!/^\d{1,20}$/.test(r.transaction_id??'')||!/^\d{1,19}$/.test(r.event_id??'')||!Number.isFinite(Date.parse(r.occurred_at)))throw Error('Invalid event row');const nextTx=BigInt(r.transaction_id),nextId=BigInt(r.event_id);if(nextTx<tx||nextTx===tx&&nextId<=id)throw Error('Invalid event ordering');tx=nextTx;id=nextId;}
 return {items:rows.map(r=>({transaction_id:r.transaction_id,event_id:r.event_id,store_id:r.store_id,entity:r.entity,entity_id:r.entity_id,operation:r.operation,occurred_at:r.occurred_at})),cursor:{after_tx:String(tx),after_id:String(id)}};
}

// Per-entity read grants. Delivery assignment is more restrictive than a store
// membership: non-platform events never include delivery IDs.
const eventGrant=Object.freeze({orders:'orders.read',inventory:'inventory.read',products:'products.read',categories:'categories.read',payments:'reports.finance'});
export function eventEntities(actor,permissions=[]){
 if(actor.platform)return Object.keys(EVENT_TABLES);
 const allowed=new Set(permissions);
 return Object.keys(eventGrant).filter(entity=>allowed.has(eventGrant[entity]));
}
export function validateEventHead(value){
 if(!value||typeof value.after_tx!=='string'||typeof value.after_id!=='string')throw Error('Invalid event head');
 const c=eventCursor(new URLSearchParams({after_tx:value.after_tx,after_id:value.after_id}));
 return {items:[],cursor:{after_tx:c.p_after_tx,after_id:c.p_after_id}};
}
