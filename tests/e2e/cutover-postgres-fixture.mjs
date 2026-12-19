import { readFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { buildCanonicalVerificationCopySql, dynamicMigrationPlan } from '../../scripts/three-tier-full-schema.mjs';
import { dynamicMigrationSql, dynamicPendingMigrationSql } from '../../scripts/three-tier-canonical-dynamic.mjs';
const fixture = 'greenplus-cutover-pg-' + randomUUID();
const pro = 'pro_00000000000040008000000000000001';
const bootstrap = readFileSync(new URL('../../docker/three-tier/full-schema/bootstrap.sql', import.meta.url), 'utf8');
function psql(db, sql) {
  const p = spawnSync('docker', ['exec', '-i', fixture, 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', db], {
    encoding: 'utf8', input: "SET statement_timeout='25s'; SET lock_timeout='5s';\n" + sql,
    timeout: 40_000, maxBuffer: 4 * 1024 * 1024,
  });
  if (p.error) throw p.error;
  if (p.status !== 0) throw Error((p.stderr || 'ERROR executing fixture SQL').split('\n').filter(x => /ERROR|FATAL|DETAIL|CONTEXT|timed out/.test(x)).slice(-7).join('\n'));
  return p.stdout.trim();
}

const id = n => "'30000000-0000-4000-8000-" + String(n).padStart(12,'0') + "'";
function check(condition, message) { if (!condition) throw Error(message); }
async function concurrent(db, sql) {
  const child=spawn('docker',['exec','-i',fixture,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',db],{windowsHide:true});
  let output='', errors='';
  child.stdout.on('data', bytes=>output+=bytes);
  child.stderr.on('data', bytes=>errors+=bytes);
  child.stdin.end("SET statement_timeout='10s'; SET lock_timeout='5s';\n"+sql);
  const limit=setTimeout(()=>child.kill(),15_000);
  const code=await new Promise(resolve=>child.on('close',resolve));
  clearTimeout(limit);
  if(code!==0) throw Error(errors);
  return JSON.parse(output);
}

async function verifyCancellation(db, scope) {
  const t = name => scope+'.'+name;
  const statement = (order, store, customer) => "SELECT "+t('gp_cancel_reserved_order')+"("+[id(order),id(store),id(customer),"'Fixture cancellation'",'false'].join(',')+");";
  psql(db, [
    'BEGIN;',
    "INSERT INTO "+t('roles')+" (role_id,role_name,is_customer) VALUES("+id(1)+",'Cutover fixture customer',true);",
    "INSERT INTO "+t('users')+" (user_id,name,email,password,role_id) VALUES ("+id(2)+",'Fixture customer','gp-a@example.invalid','fixture',"+id(1)+"),("+id(3)+",'Other customer','gp-b@example.invalid','fixture',"+id(1)+");",
    "INSERT INTO "+t('roles')+" (role_id,role_name,is_manager) VALUES("+id(11)+",'Cutover fixture manager',true);",
    "INSERT INTO "+t('users')+" (user_id,name,email,password,role_id,status) VALUES ("+id(12)+",'Fixture manager A','gp-manager-a@example.invalid','fixture',"+id(11)+",'active'),("+id(13)+",'Fixture manager B','gp-manager-b@example.invalid','fixture',"+id(11)+",'active');",
    "INSERT INTO "+t('stores')+" (store_id,name,address,manager_id) VALUES ("+id(4)+",'Fixture store A','Synthetic fixture',"+id(12)+"),("+id(5)+",'Fixture store B','Synthetic fixture',"+id(13)+");",
    "INSERT INTO "+t('products')+" (product_id,name,unit,store_id) VALUES ("+id(6)+",'Fixture product','unit',"+id(4)+");",
    "INSERT INTO "+t('batches')+" (batch_id,product_id,harvest_date,expire_date,quantity,store_id) VALUES ("+id(7)+","+id(6)+",CURRENT_DATE,CURRENT_DATE+1,10,"+id(4)+");",
    "INSERT INTO "+t('inventory')+" (batch_id,quantity_available,quantity_reserved,store_id) VALUES ("+id(7)+",6,4,"+id(4)+");",
    ...[8,9,10].flatMap((order,index)=>[
      "INSERT INTO "+t('orders')+" (order_id,user_id,total_amount,delivery_address,status,store_id) VALUES ("+id(order)+","+id(2)+",10000,'Synthetic fixture','pending',"+id(4)+");",
      "INSERT INTO "+t('order_items')+" (order_id,product_id,batch_id,quantity,price,store_id) VALUES ("+id(order)+","+id(6)+","+id(7)+",2,5000,"+id(4)+");",
      "INSERT INTO "+t('payments')+" (order_id,method,amount,status,store_id) VALUES ("+id(order)+",'cod',10000,'"+(index===1?'paid':'pending')+"',"+id(4)+");",
      index<2 ? "INSERT INTO "+t('checkout_requests')+" (user_id,store_id,idempotency_key,request_hash,order_id) VALUES ("+id(2)+","+id(4)+",'gp-fixture-"+order+"','fixture',"+id(order)+");" : '',
    ]),
    'COMMIT;',
  ].join('\n'));
  check(JSON.parse(psql(db,statement(8,5,2))).error==='not_found','Foreign store not denied');
  check(JSON.parse(psql(db,statement(8,4,3))).error==='not_found','Foreign customer not denied');
  check(JSON.parse(psql(db,statement(9,4,2))).error==='conflict','Paid order not blocked');
  check(JSON.parse(psql(db,statement(10,4,2))).error==='conflict','Unproven reservation not blocked');
  const stock="SELECT quantity_available||':'||quantity_reserved FROM "+t('inventory')+" WHERE batch_id="+id(7)+";";
  check(psql(db,stock)==='6:4','Denied requests changed inventory');
  const results=await Promise.all([concurrent(db,statement(8,4,2)),concurrent(db,statement(8,4,2))]);
  check(results.every(result=>result.status==='cancelled'&&result.payment_status==='cancelled'),'Concurrent cancellations returned inconsistent states');
  check(psql(db,stock)==='8:2','Concurrent retry restored stock incorrectly');
  const changes=psql(db,'SELECT o.status,p.status FROM '+t('orders')+' o JOIN '+t('payments')+' p USING(order_id) WHERE o.order_id='+id(8)+';');
  check(changes==='cancelled|cancelled','Persisted cancellation status missing');
  const acl=psql(db,"SELECT has_function_privilege('anon','"+t('gp_cancel_reserved_order')+"(uuid,uuid,uuid,text,boolean)','execute'),has_function_privilege('authenticated','"+t('gp_cancel_reserved_order')+"(uuid,uuid,uuid,text,boolean)','execute'),has_function_privilege('service_role','"+t('gp_cancel_reserved_order')+"(uuid,uuid,uuid,text,boolean)','execute');");
  check(acl==='f|f|t','Unexpected cancellation RPC grants');
  console.log('PASS '+db+'/'+scope+' cancellation: two concurrent successes, one restoration 6:4 -> 8:2, order/payment cancelled; foreign customer/store, paid order and missing provenance denied, service-only RPC.');
}


async function verifyRoutedCheckout(db,scope) {
  const t=name=>scope+'.'+name;
  const uuid=n=>id(n).slice(1,-1);const uuidLiteral=value=>"'"+value+"'";
  const route={meters:2600,origin_latitude:10,origin_longitude:106};
  const req={mode:'selected',idempotency_key:'routed-selected-001',item_ids:[uuid(23)],address:'Synthetic fixture',latitude:10.01,longitude:106.01,route,expected_total:30000};
  const sql=(request,store=4,customer=2)=>"SELECT "+t('gp_checkout_routed')+"("+id(customer)+","+id(store)+","+ "'"+JSON.stringify(request).replaceAll("'","''")+"'::jsonb);";
  const result=(request,store=4,customer=2)=>JSON.parse(psql(db,sql(request,store,customer)));
  const denied=(request,store=4,customer=2)=>{let failed=false;try{result(request,store,customer);}catch(error){failed=true;check(/ERROR/.test(String(error)),'Unexpected fixture failure');}check(failed,'Rejected checkout returned success');};
  const deniedPayment=(reference,provider,transaction,amount,success,event)=>{let failed=false;try{psql(db,"SELECT "+t('gp_apply_payment_notification')+"('"+provider+"','"+reference+"','"+transaction+"',"+amount+","+success+",'"+event+"');");}catch(error){failed=true;check(/ERROR/.test(String(error)),'Unexpected payment fixture failure');}check(failed,'Invalid payment callback was accepted');};
  const stock=()=>psql(db,"SELECT sum(quantity_available)||':'||sum(quantity_reserved) FROM "+t('inventory')+" WHERE store_id="+id(4)+" AND batch_id IN ("+id(7)+","+id(40)+");");
  const cart=()=>psql(db,"SELECT cart_item_id FROM "+t('cart_items')+" WHERE cart_id="+id(22)+" ORDER BY cart_item_id;");
  psql(db,[
    'BEGIN;',
    "UPDATE "+t('stores')+" SET latitude=10,longitude=106 WHERE store_id="+id(4)+";",
    "INSERT INTO "+t('store_settings')+" (store_id,shipping_config) VALUES("+id(4)+",'"+JSON.stringify({base_fee:15000,min_fee:15000,per_km:3000,free_from:30000,max_radius_km:25,distance_bands:[{up_to_km:2,per_km:1000},{up_to_km:4,per_km:2000}]})+"'::jsonb) ON CONFLICT(store_id) DO UPDATE SET shipping_config=excluded.shipping_config;",
    "UPDATE "+t('products')+" SET status='active' WHERE product_id="+id(6)+";",
    "UPDATE "+t('inventory')+" SET quantity_available=1 WHERE batch_id="+id(7)+";",
    "INSERT INTO "+t('batches')+" (batch_id,product_id,harvest_date,expire_date,quantity,status,store_id) VALUES("+id(40)+","+id(6)+",CURRENT_DATE,CURRENT_DATE+2,8,'available',"+id(4)+");",
    "INSERT INTO "+t('inventory')+" (batch_id,quantity_available,quantity_reserved,store_id) VALUES("+id(40)+",8,0,"+id(4)+");",
    "INSERT INTO "+t('prices')+" (batch_id,price,date,status,store_id) VALUES("+id(7)+",20000,CURRENT_DATE,'active',"+id(4)+"),("+id(40)+",20000,CURRENT_DATE,'active',"+id(4)+"),("+id(40)+",99999,CURRENT_DATE+1,'active',"+id(4)+");",
    "INSERT INTO "+t('promotions')+" (store_id,scope,product_id,discount_type,discount_value,start_at,end_at,status) VALUES("+id(4)+",'product',"+id(6)+",'percentage',25,now()-interval '1 day',now()+interval '1 day','active');",
    "INSERT INTO "+t('carts')+" (cart_id,user_id,store_id) VALUES("+id(22)+","+id(2)+","+id(4)+");",
    "INSERT INTO "+t('cart_items')+" (cart_item_id,cart_id,store_id,product_id,quantity,note) VALUES("+id(23)+","+id(22)+","+id(4)+","+id(6)+",2,'Selected'),("+id(24)+","+id(22)+","+id(4)+","+id(6)+",1,'Not selected');",
    'COMMIT;',
  ].join('\n'));
  const before=stock(),cartBefore=cart();
  const preview=result({...req,preview:true});
  check(preview.subtotal===30000&&preview.fee===0&&preview.total===30000,'Promotion-aware free shipping preview wrong');
  check(stock()===before&&cart()===cartBefore,'Preview mutated stock/cart');
  check(result({...req,route:null}).route_required===true,'Fresh replay probe did not require route');
  denied({...req,expected_total:1});
  denied({...req,route:{...route,origin_latitude:11}});
  denied({...req,route:{...route,meters:25001}});
  denied({...req,item_ids:[uuid(999)]});
  denied(req,4,3);
  denied(req,5,2);
  check(stock()===before&&cart()===cartBefore,'Rejected checkout changed data');
  const orders=await Promise.all([concurrent(db,sql(req)),concurrent(db,sql(req))]);
  check(orders[0].order_id===orders[1].order_id&&orders.every(o=>o.total_amount===30000&&o.delivery_fee===0),'Concurrent checkout not idempotent');
  check(stock()==='7:4'&&cart()===uuid(24),'Selected checkout changed wrong cart/stock');
  const order=orders[0].order_id;
  const attempt=JSON.parse(psql(db,"SELECT "+t('gp_begin_online_payment')+"("+uuidLiteral(order)+","+id(2)+","+id(4)+",'vnpay','fixture-payment-request-0001');"));
  check(attempt.status==='pending'&&attempt.provider==='vnpay'&&attempt.amount===30000&&/^G[A-Za-z0-9_-]{44}$/.test(attempt.reference),'Online payment attempt was not created safely');
  const replayAttempt=JSON.parse(psql(db,"SELECT "+t('gp_begin_online_payment')+"("+uuidLiteral(order)+","+id(2)+","+id(4)+",'vnpay','fixture-payment-request-0001');"));
  check(replayAttempt.reference===attempt.reference&&replayAttempt.replayed===true,'Payment initiation retry was not idempotent');
  const context=JSON.parse(psql(db,"SELECT "+t('gp_lookup_payment_attempt')+"('"+attempt.reference+"','vnpay');"));
  check(context.amount===30000&&context.order_id===order&&context.store_id===uuid(4),'Payment callback context escaped tenant/order scope');
  deniedPayment(context.reference,'vnpay','fixture-vnpay-tx-001',29999,true,'fixture-payment-event-0001');
  const settled=JSON.parse(psql(db,"SELECT "+t('gp_apply_payment_notification')+"('vnpay','"+context.reference+"','fixture-vnpay-tx-001',30000,true,'fixture-payment-event-0001');"));
  check(settled.status==='paid'&&settled.replayed===false,'Verified payment was not settled');
  const replaySettle=JSON.parse(psql(db,"SELECT "+t('gp_apply_payment_notification')+"('vnpay','"+context.reference+"','fixture-vnpay-tx-001',30000,true,'fixture-payment-event-0001');"));
  check(replaySettle.status==='paid'&&replaySettle.replayed===true,'Duplicate payment notification was not idempotent');
  check(psql(db,"SELECT status||'|'||method FROM "+t('payments')+" WHERE order_id='"+order+"';")==='paid|vnpay','Payment row was not linked to settled provider attempt');
  check(psql(db,"SELECT count(*) FROM "+t('gp_payment_refunds')+" WHERE order_id='"+order+"';")==='0','Normal payment incorrectly queued a refund');
  check(psql(db,"SELECT o.total_amount::text||'|'||p.amount::text FROM "+t('orders')+" o JOIN "+t('payments')+" p USING(order_id) WHERE o.order_id='"+order+"';")==='30000.00|30000.00','Order/payment amount mismatch');
  check(psql(db,"SELECT count(DISTINCT batch_id) FROM "+t('order_items')+" WHERE order_id='"+order+"';")==='2','Expected FEFO split across two batches');
  check(result({...req,route:null}).order_id===order,'Committed replay depended on router or remaining cart');
  denied({...req,item_ids:[uuid(24)],route:null});
  const buy={mode:'buy-now',product:uuid(6),quantity:1,idempotency_key:'routed-buy-001',address:req.address,latitude:req.latitude,longitude:req.longitude,route,expected_total:34000};
  const buyPreview=result({...buy,preview:true});
  check(buyPreview.subtotal===15000&&buyPreview.fee===19000&&buyPreview.total===34000,'Progressive distance band preview wrong');
  const purchase=result(buy);
  check(purchase.total_amount===34000&&purchase.delivery_fee===19000&&cart()===uuid(24)&&stock()==='6:5','Buy-now did not preserve cart or stock');
  const buyPayment=JSON.parse(psql(db,"SELECT "+t('gp_begin_online_payment')+"("+uuidLiteral(purchase.order_id)+","+id(2)+","+id(4)+",'momo','fixture-momo-request-0001');"));
  check(buyPayment.provider==='momo'&&buyPayment.status==='pending','MoMo attempt setup failed');
  const cancelled=JSON.parse(psql(db,"SELECT "+t('gp_cancel_reserved_order')+"('"+purchase.order_id+"',"+id(4)+","+id(2)+",'Fixture cancellation',false);"));
  check(cancelled.status==='cancelled'&&stock()==='7:4','Routed checkout cancellation provenance missing');
  const late=JSON.parse(psql(db,"SELECT "+t('gp_apply_payment_notification')+"('momo','"+buyPayment.reference+"','fixture-momo-tx-001',34000,true,'fixture-momo-event-0001');"));
  check(late.status==='refund_required'&&late.refund_required===true,'Late payment after cancellation was not queued for refund');
  check(psql(db,"SELECT status FROM "+t('gp_payment_refunds')+" WHERE order_id='"+purchase.order_id+"';")==='pending','Late captured payment did not create durable refund work');
  const expiredPurchase=result({...buy,idempotency_key:'routed-buy-expired-001'});
  const expiredAttempt=JSON.parse(psql(db,"SELECT "+t('gp_begin_online_payment')+"("+uuidLiteral(expiredPurchase.order_id)+","+id(2)+","+id(4)+",'vnpay','fixture-expired-request-0001');"));
  psql(db,"UPDATE "+t('gp_payment_attempts')+" SET expires_at=now()-interval '1 second' WHERE merchant_reference='"+expiredAttempt.reference+"';");
  const replacementAttempt=JSON.parse(psql(db,"SELECT "+t('gp_begin_online_payment')+"("+uuidLiteral(expiredPurchase.order_id)+","+id(2)+","+id(4)+",'vnpay','fixture-replacement-request-0001');"));
  check(replacementAttempt.reference!==expiredAttempt.reference&&replacementAttempt.status==='pending','Expired provider attempt did not allow a safe replacement');
  const lateExpired=JSON.parse(psql(db,"SELECT "+t('gp_apply_payment_notification')+"('vnpay','"+expiredAttempt.reference+"','fixture-expired-tx-001',34000,true,'fixture-expired-event-0001');"));
  check(lateExpired.status==='refund_required'&&psql(db,"SELECT status||'|'||transaction_id FROM "+t('payments')+" WHERE order_id='"+expiredPurchase.order_id+"';")==='pending|'+replacementAttempt.reference,'Old expired callback overwrote the replacement payment attempt');
  check(psql(db,"SELECT count(*) FROM "+t('gp_payment_refunds')+" WHERE order_id='"+expiredPurchase.order_id+"' AND provider_transaction_id='fixture-expired-tx-001' AND status='pending';")==='1','Late payment after expiry was not queued for refund');
  const replacementSettled=JSON.parse(psql(db,"SELECT "+t('gp_apply_payment_notification')+"('vnpay','"+replacementAttempt.reference+"','fixture-replacement-tx-001',34000,true,'fixture-replacement-event-0001');"));
  check(replacementSettled.status==='paid'&&psql(db,"SELECT status||'|'||transaction_id FROM "+t('payments')+" WHERE order_id='"+expiredPurchase.order_id+"';")==='paid|fixture-replacement-tx-001','Replacement attempt did not settle independently');
  const acl=psql(db,"SELECT has_function_privilege('anon','"+t('gp_checkout_routed')+"(uuid,uuid,jsonb)','execute'),has_function_privilege('authenticated','"+t('gp_checkout_routed')+"(uuid,uuid,jsonb)','execute'),has_function_privilege('service_role','"+t('gp_checkout_routed')+"(uuid,uuid,jsonb)','execute');");
  check(acl==='f|f|t','Unexpected checkout grants');
  console.log('PASS '+db+'/'+scope+' routed checkout: promotion, FEFO, distance bands, preview, conflict rollback, concurrent replay, buyer ownership, exact cart removal, payment, cancellation.');
}

function docker(arguments_, timeout = 35_000) {
  const result = spawnSync('docker', arguments_, { encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 1024 * 1024 });
  if (result.error?.code === 'ENOENT') {
    throw new Error('Docker CLI is not installed or not on PATH. Start Docker Desktop and rerun this isolated PostgreSQL 17 fixture; no database or volume was changed.');
  }
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim());
  return result.stdout.trim();
}

async function main() {
  let created = false;
  try {
    docker(['run', '--pull=never', '--rm', '--detach', '--name', fixture, '--network', 'none',
      '--tmpfs', '/var/lib/postgresql/data:rw,size=512m', '--env', 'POSTGRES_HOST_AUTH_METHOD=trust', 'postgres:17-alpine']);
    created = true;

    // TCP inside the container only becomes available after image initialization.
    const deadline = Date.now() + 25_000;
    for (;;) {
      try {
        docker(['exec', fixture, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'], 3_000);
        break;
      } catch (error) {
        if (Date.now() >= deadline) throw error;
        await sleep(500);
      }
    }

    psql('postgres', 'CREATE DATABASE gp_cutover_enterprise;');
    for (const database of ['postgres', 'gp_cutover_enterprise']) {
      psql(database, bootstrap + '\nCREATE PUBLICATION supabase_realtime;');
      check(/^17\./.test(psql(database, 'SHOW server_version;')), 'PostgreSQL 17 required');
    }
    for (const [database, schema] of [['postgres', 'public'], ['postgres', pro], ['gp_cutover_enterprise', 'public']]) {
      const plan = dynamicMigrationPlan(schema);
      check(plan.length === 29 && plan[28].name === '0029_online_payment_lifecycle.sql' && plan[27].name === '0028_routed_checkout.sql' && plan[26].name === '0027_atomic_order_cancellation.sql', '0027 migration missing');
      psql(database, dynamicMigrationSql({ schema }, plan.slice(0, 26)));
      const history = () => psql(database, "SELECT migration||'|'||source_sha256 FROM greenplus_meta.dynamic_schema_migrations WHERE scope='" + schema + "' ORDER BY migration;");
      psql(database, dynamicPendingMigrationSql(schema, history(), plan));
      check(history().replaceAll('\r\n', '\n') === plan.map(row => row.name + '|' + row.sha256).join('\n'), 'Migration ledger readback mismatch');
      check(psql(database, buildCanonicalVerificationCopySql(schema)) === 'PASS', 'Expected canonical schema/RLS/RPC check to pass');
      console.log('PASS PostgreSQL 17 migration history and schema ' + database + '/' + schema);
      await verifyCancellation(database, schema);
      await verifyRoutedCheckout(database, schema);
    }
  } finally {
    if (created) docker(['stop', '--timeout', '5', fixture], 15_000);
  }
}

main().catch(error => {
  console.error(`BLOCKED: ${error.message}`);
  process.exitCode = 1;
});
