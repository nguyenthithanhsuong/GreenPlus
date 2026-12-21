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

function verifyLiveDeliveryFix(db, scope) {
  const t = name => scope + '.' + name;
  const fix = (shipper, accuracy, captured, stop = false) =>
    'SELECT ' + t('gp_write_delivery_fix') + '(' + [id(shipper), id(52), '10.01', '106.01', accuracy, captured, stop].join(',') + ');';
  const visible = (customer) => psql(db, 'SELECT ' + t('gp_read_delivery_position') + '(' + id(customer) + ',' + id(52) + ') IS NOT NULL;');
  const denied = (sql, expected) => {
    try { psql(db, sql); } catch (error) { check(String(error).includes(expected), 'Unexpected GPS failure: ' + error); return; }
    throw Error('Unauthorized or invalid GPS fixture call succeeded');
  };
  psql(db, [
    `INSERT INTO ${t('roles')} (role_id,role_name,is_shipper) VALUES (${id(50)},'GPS fixture shipper',true);`,
    `INSERT INTO ${t('users')} (user_id,name,email,password,role_id,status) VALUES
      (${id(51)},'GPS fixture shipper','gps@example.invalid','fixture',${id(50)},'active'),
      (${id(54)},'Other shipper','gps-other@example.invalid','fixture',${id(50)},'active');`,
    `INSERT INTO ${t('store_members')} (store_id,user_id,role_id,status) VALUES (${id(4)},${id(51)},${id(50)},'active'),
      (${id(5)},${id(54)},${id(50)},'active'),
      (${id(4)},${id(12)},${id(11)},'active'),(${id(5)},${id(13)},${id(11)},'active')
      ON CONFLICT(store_id,user_id) DO UPDATE SET status=excluded.status;`,
    `SELECT ${t('gp_set_shipper_availability')}(${id(51)},${id(4)},true);`,
    `INSERT INTO ${t('orders')} (order_id,user_id,total_amount,delivery_address,status,store_id)
      VALUES (${id(52)},${id(2)},10000,'Synthetic fixture','delivering',${id(4)});`,
    `INSERT INTO ${t('deliveries')} (delivery_id,order_id,employee_id,store_id,status)
      VALUES (${id(53)},${id(52)},${id(51)},${id(4)},'delivering');`,
  ].join('\n'));
  denied(fix(54, 12, 'now()'), 'Delivery unavailable');
  denied(fix(51, 500, 'now()'), 'Invalid or expired');
  denied(fix(51, 12, "now()-interval '1 minute'"), 'Invalid or expired');
  const time = psql(db, 'SELECT now()::text;');
  const call = fix(51, 12, "'" + time + "'");
  const accepted = JSON.parse(psql(db, call));
  check(accepted.accepted === true && accepted.recorded_at, 'Fix acknowledgement missing');
  check(psql(db, `SELECT accuracy_m||'|'||(captured_at IS NOT NULL) FROM ${t('gp_delivery_positions')} WHERE delivery_id=${id(53)};`) === '12|true', 'GPS fix did not persist');
  check(JSON.parse(psql(db, call)).recorded_at === accepted.recorded_at, 'Replay refreshed existing fix');
  check(visible(2) === 't' && visible(3) === 'f', 'Wrong customer sharing scope');
  check(psql(db, `SELECT jsonb_array_length(${t('gp_staff_delivery_locations')}(${id(12)},${id(4)}));`) === '1', 'Staff fleet read did not find assignment');
  denied(`SELECT ${t('gp_staff_delivery_locations')}(${id(13)},${id(4)});`, 'Store access denied');
  denied(fix(51, 12, "'" + time + "'::timestamptz-interval '1 second'"), 'Out-of-order');
  psql(db, fix(51, 'null', 'null', true));
  check(visible(2) === 'f', 'Stop should remove customer location');
  denied(call, 'Invalid or expired');
  psql(db, `UPDATE ${t('deliveries')} SET gp_location_stopped_at=NULL WHERE delivery_id=${id(53)};`);
  psql(db, fix(51, 12, 'now()'));
  psql(db, `UPDATE ${t('deliveries')} SET status='delivered' WHERE delivery_id=${id(53)};`);
  check(visible(2) === 'f' && psql(db, `SELECT count(*) FROM ${t('gp_delivery_positions')} WHERE delivery_id=${id(53)};`) === '0', 'Terminal delivery retained location');
  console.log('PASS ' + db + '/' + scope + ' GPS persist, replay, stop, terminal cleanup, foreign Customer, staff and Shipper denial.');
  const availability = (on) => `SELECT ${t('gp_set_shipper_availability')}(${id(51)},${id(4)},${on});`;
  const dispatch = (shipper, captured, stop = false) =>
    `SELECT ${t('gp_write_dispatch_fix')}(${id(shipper)},${id(4)},10.02,106.02,14,${captured},${stop});`;
  const candidates = () => JSON.parse(psql(db, `SELECT ${t('gp_staff_dispatch_candidates')}(${id(12)},${id(4)});`)).items;
  psql(db, availability(false));
  denied(dispatch(51, 'now()'), 'Dispatch availability required');
  psql(db, availability(true));
  psql(db, `UPDATE ${t('gp_shipper_availability')} SET updated_at=now()-interval '10 seconds',
    dispatch_stopped_at=now()-interval '10 seconds' WHERE user_id=${id(51)} AND store_id=${id(4)};`);
  denied(dispatch(54, 'now()'), 'Dispatch availability required');
  denied(`SELECT ${t('gp_staff_dispatch_candidates')}(${id(13)},${id(4)});`, 'Store access denied');
  const dispatchTime = psql(db, 'SELECT now()::text;');
  const captured = "'" + dispatchTime + "'";
  const receipt = JSON.parse(psql(db, dispatch(51, captured)));
  check(receipt.accepted && receipt.recorded_at, 'Dispatch acknowledgement missing');
  check(JSON.parse(psql(db, dispatch(51, captured))).recorded_at === receipt.recorded_at, 'Dispatch replay refreshed receipt');
  const [candidate] = candidates();
  check(candidate.user_id && candidate.active_deliveries === 0 && candidate.position?.accuracy_m === 14,
    'Tenant dispatch list did not read back available Shipper fix');
  check(visible(2) === 'f', 'Dispatch consent leaked position to Customer');
  psql(db, availability(false));
  check(candidates()[0].position === null && !candidates()[0].available, 'Off-duty toggle did not clear dispatch sharing');
  check(psql(db, `SELECT dispatch_latitude IS NULL FROM ${t('gp_shipper_availability')} WHERE user_id=${id(51)};`) === 't',
    'Off-duty record retained precise GPS');
  denied(dispatch(51, captured), 'Dispatch availability required');
  psql(db, availability(true));
  denied(dispatch(51, captured), 'Invalid dispatch fix');
  console.log('PASS ' + db + '/' + scope + ' dispatch freshness, separate consent and Customer visibility, off-duty fence and foreign actor denial.');
}
function mustReject(db, sql, expected) {
  try { psql(db, sql); } catch (error) {
    check(expected.test(String(error)), 'Unexpected rejection: ' + error);
    return;
  }
  throw Error('Expected fixture mutation to fail');
}

async function verifyAssignments(db, scope) {
  const t = name => scope + '.' + name;
  const assign = (order, target = 51, actor = 12, expected = null) =>
    `SELECT to_jsonb(${t('gp_assign_delivery')}(${id(actor)},${id(4)},${id(order)},${id(target)},${expected ? id(expected) : 'null'},null,null));`;
  const start = (order, target) =>
    `SELECT ${t('gp_start_order_delivery')}(${id(12)},${id(4)},${id(order)},${id(target)},null);`;
  psql(db, [
    `INSERT INTO ${t('users')} (user_id,name,email,password,role_id,status) VALUES
     (${id(55)},'Second on-duty shipper','gps-second@example.invalid','fixture',${id(50)},'active');`,
    `INSERT INTO ${t('store_members')} (store_id,user_id,role_id,status) VALUES (${id(4)},${id(55)},${id(50)},'active');`,
    `SELECT ${t('gp_set_shipper_availability')}(${id(55)},${id(4)},true);`,
    ...[60,61,62,63,64,65].map(order => `INSERT INTO ${t('orders')} (order_id,user_id,total_amount,delivery_address,status,store_id)
     VALUES (${id(order)},${id(2)},10000,'Synthetic fixture','preparing',${id(4)});`),
    `UPDATE ${t('orders')} SET status='preparing' WHERE order_id IN (${id(9)},${id(10)});`,
  ].join('\n'));
  mustReject(db, assign(60,51,13), /Active staff membership/);
  mustReject(db, assign(60,54), /Shipper is off duty/);
  for (const order of [60,61,62,63]) psql(db, assign(order));
  const race = await Promise.allSettled([concurrent(db,assign(64)),concurrent(db,assign(65))]);
  check(race.filter(result => result.status==='fulfilled').length === 1 &&
    race.some(result => result.status==='rejected' && /capacity reached/.test(String(result.reason))), 'Capacity race admitted too many orders');
  check(psql(db, `SELECT count(*) FROM ${t('deliveries')} WHERE employee_id=${id(51)} AND status='assigned';`) === '5',
    'Wrong active assignment count after race');
  mustReject(db, assign(60,55), /Assignment changed/);
  const original = psql(db, assign(60));
  check(psql(db, assign(60,55,12,51)) === original, 'Reassignment should keep the original delivery row');
  mustReject(db, assign(60,51), /Assignment changed/);
  check(psql(db, `SELECT (employee_id=${id(55)}) AND gp_location_stopped_at IS NOT NULL FROM ${t('deliveries')} WHERE order_id=${id(60)};`) === 't',
    'Reassignment did not fence old samples');
  mustReject(db, start(10,55), /Unproven inventory reservation/);
  const stock = () => psql(db, `SELECT quantity_available||':'||quantity_reserved FROM ${t('inventory')} WHERE batch_id=${id(7)};`).split(':').map(Number);
  const before = stock();
  psql(db, start(9,55));
  const after = stock();
  check(before[0] === after[0] && before[1]-after[1] === 2, 'Start should release only the order reservation once');
  mustReject(db, start(9,55), /no longer preparing/);
  check(stock().join(':') === after.join(':'), 'Repeated start changed inventory');
  check(psql(db, `SELECT o.status||'|'||d.status FROM ${t('orders')} o JOIN ${t('deliveries')} d USING(order_id) WHERE o.order_id=${id(9)};`)
    === 'delivering|delivering', 'Order and delivery did not transition together');
  console.log('PASS ' + db + '/' + scope + ' atomic assignment capacity, compare-and-set, cross-tenant staff denial, reservation consumption and retry.');
}

async function verifyPromotionApproval(db, scope) {
  const t = name => scope + '.' + name;
  const decision = (actor=12,discount=20) => `SELECT ${t('ai_decide_promotion')}(${id(4)},${id(66)},${id(actor)},'accepted',${discount});`;
  const state = () => psql(db,`SELECT status FROM ${t('promotion_suggestions')} WHERE id=${id(66)};`);
  psql(db, `INSERT INTO ${t('promotion_suggestions')}
    (id,store_id,product_id,batch_id,suggested_discount_pct,suggested_start_at,suggested_end_at,reason,model_version)
    VALUES (${id(66)},${id(4)},${id(6)},${id(40)},20,now()-interval '1 minute',now()+interval '6 days','Synthetic fixture','fixture');`);
  mustReject(db, decision(13), /Active Manager membership/);
  mustReject(db, decision(), /Stock or expiry/);
  psql(db,`UPDATE ${t('promotion_suggestions')} SET suggested_end_at=now()+interval '1 hour' WHERE id=${id(66)};
    UPDATE ${t('inventory')} SET quantity_available=0 WHERE batch_id=${id(40)};`);
  mustReject(db, decision(), /Stock or expiry/);
  check(state() === 'pending','Stock failure changed suggestion');
  psql(db,`UPDATE ${t('inventory')} SET quantity_available=2 WHERE batch_id=${id(40)};`);
  const results = await Promise.all([concurrent(db,decision()),concurrent(db,decision())]);
  check(results.every(result => result.status==='accepted') && state()==='accepted','Retry did not return the durable approval');
  mustReject(db, decision(12,21), /already decided/);
  const count = psql(db,`SELECT count(*) FROM ${t('promotions')} WHERE suggestion_id=${id(66)} AND discount_value=20;`);
  const audit = psql(db,`SELECT count(*) FROM ${t('audit_logs')} WHERE entity_id=${id(66)} AND action='ai.promotion.accepted';`);
  check(count === '1' && audit === '1','Concurrent approval duplicated a promotion or audit');
  console.log('PASS ' + db + '/' + scope + ' promotion stock and expiry rejection, tenant denial and concurrent exact retry.');
}

async function verifyDurableAiMaintenance(db,scope) {
 const t=name=>scope+'.'+name;
 const literal=value=>"'"+String(value).replaceAll("'","''")+"'";
 const submit=(store=4,customer=2)=>`SELECT ${t('gp_submit_complaint')}(${id(store)},${id(customer)},${id(9)},'quality','Synthetic fixture complaint');`;
 const claim=store=>`SELECT coalesce(${t('gp_claim_ai_job')}(${id(store)}),'null'::jsonb);`;
 const finish=(job,result,failed=false,store=4)=>`SELECT ${t('gp_finish_ai_job')}(${id(store)},${literal(job.id)},${literal(job.lease)},${literal(JSON.stringify(result))}::jsonb,${failed});`;
 mustReject(db,submit(5),/Order not found/);
 mustReject(db,submit(4,3),/Order not found/);
 const complaint=JSON.parse(psql(db,submit()));
 check(complaint.status==='pending'&&complaint.complaintId,'Complaint persisted without identity');
 const jobs=await Promise.all([concurrent(db,claim(4)),concurrent(db,claim(4))]);
 const job=jobs.find(x=>x?.kind==='complaints');
 check(job&&jobs.filter(Boolean).length===1,'Concurrent lease double claimed');
 check(psql(db,`SELECT count(*) FROM ${t('gp_ai_jobs')} WHERE store_id=${id(4)} AND status='running';`)==='1','Lease missing');
 const failed=JSON.parse(psql(db,finish(job,null,true)));
 check(failed.status==='retry','Failure did not schedule retry');
 check(psql(db,`SELECT ${t('gp_claim_ai_job')}(${id(4)}) IS NULL;`)==='t','Backoff not enforced');
 psql(db,`UPDATE ${t('gp_ai_jobs')} SET due_at=now()-interval '1 second' WHERE id=${literal(job.id)};`);
 const retry=JSON.parse(psql(db,claim(4)));
 check(retry.id===job.id&&retry.lease!==job.lease,'New lease token required');
 const classification={runtime:'serverless',mode:'transparent_rules',requires_human_review:true,category:'quality',priority:'medium',confidence:0.8,signals:[]};
 mustReject(db,finish(job,classification),/Job lease expired or denied/);
 mustReject(db,finish(retry,classification,false,5),/Job lease expired or denied/);
 psql(db,`UPDATE ${t('gp_ai_jobs')} SET lease_until=now()-interval '1 second' WHERE id=${literal(retry.id)};`);
 const recovered=JSON.parse(psql(db,claim(4)));
 check(recovered.id===retry.id&&recovered.lease!==retry.lease,'Expired lease was not reclaimed');
 mustReject(db,finish(retry,classification),/Job lease expired or denied/);
 const completed=JSON.parse(psql(db,finish(recovered,classification)));
 check(completed.status==='succeeded'&&completed.written===1,'Complaint result did not commit');
 mustReject(db,finish(recovered,classification),/Job lease expired or denied/);
 check(psql(db,`SELECT count(*) FROM ${t('ai_complaint_triage')} WHERE complaint_id=${literal(complaint.complaintId)} AND store_id=${id(4)};`)==='1','Duplicate or missing triage result');
 const seeded=JSON.parse(psql(db,`SELECT ${t('gp_seed_ai_jobs')}(${id(4)});`));
 check(seeded.forecasts>0,'No forecast jobs seeded');
 check(JSON.parse(psql(db,`SELECT ${t('gp_seed_ai_jobs')}(${id(4)});`)).forecasts===0,'Daily seed replay duplicated work');
 const forecast=JSON.parse(psql(db,claim(4)));
 check(forecast.kind==='forecast'&&forecast.payload.items.length>0,'Forecast source missing');
 const rows=forecast.payload.items.map(row=>({...row,store_id:forecast.payload.store_id,
  predicted_daily_units:1,predicted_14d_units:14,stockout_date:null,days_to_expiry:2,training_days:1,
  validation_mae:null,confidence:'low',model_version:'fixture-only',alerts:['near_expiry']}));
 const result={runtime:'serverless',store_id:forecast.payload.store_id,items:rows};
 const bogus={...result,items:[{...rows[0],batch_id:'00000000-0000-4000-8000-000000000000'}]};
 mustReject(db,finish(forecast,bogus),/Forecast subject denied/);
 check(JSON.parse(psql(db,finish(forecast,result))).written===rows.length,'Forecast persistence missing');
 check(psql(db,`SELECT count(*) FROM ${t('gp_ai_jobs')} WHERE store_id=${id(4)} AND kind='promotion';`)===String(rows.length),'Promotion follow-ups not committed');
 // Restore stale coordinates in the disposable fixture; privacy cleanup must erase them physically.
 psql(db,`UPDATE ${t('gp_shipper_availability')} SET dispatch_latitude=10.1,dispatch_longitude=106.1,dispatch_accuracy_m=10,
  dispatch_recorded_at=now()-interval '1 minute',dispatch_captured_at=now()-interval '1 minute' WHERE user_id=${id(55)} AND store_id=${id(4)};`);
 const cleaned=JSON.parse(psql(db,`SELECT ${t('gp_cleanup_live_positions')}(${id(4)});`));
 check(cleaned.dispatch_cleared>=1&&psql(db,`SELECT dispatch_latitude IS NULL FROM ${t('gp_shipper_availability')} WHERE user_id=${id(55)} AND store_id=${id(4)};`)==='t','Stale GPS retained');
 check(psql(db,`SELECT has_function_privilege('anon','${t('gp_claim_ai_job')}(uuid)','execute'),has_function_privilege('authenticated','${t('gp_finish_ai_job')}(uuid,uuid,uuid,jsonb,boolean)','execute');`)==='f|f','Maintenance RPC publicly callable');
 console.log('PASS '+db+'/'+scope+' durable complaint, forecast persistence, tenant denial, concurrent claim, backoff, replay, expired lease and GPS cleanup.');
}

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
      check(plan.length === 34 && plan[33].name === '0034_durable_ai_maintenance.sql' && plan[32].name === '0033_atomic_ai_promotion_approval.sql' && plan[31].name === '0032_atomic_delivery_assignment.sql' && plan[30].name === '0031_dispatch_location_consent.sql' && plan[29].name === '0030_live_delivery_fixes.sql' && plan[28].name === '0029_online_payment_lifecycle.sql' && plan[27].name === '0028_routed_checkout.sql' && plan[26].name === '0027_atomic_order_cancellation.sql', 'Cutover migration history incomplete');
      psql(database, dynamicMigrationSql({ schema }, plan.slice(0, 26)));
      const history = () => psql(database, "SELECT migration||'|'||source_sha256 FROM greenplus_meta.dynamic_schema_migrations WHERE scope='" + schema + "' ORDER BY migration;");
      psql(database, dynamicPendingMigrationSql(schema, history(), plan));
      check(history().replaceAll('\r\n', '\n') === plan.map(row => row.name + '|' + row.sha256).join('\n'), 'Migration ledger readback mismatch');
      check(psql(database, buildCanonicalVerificationCopySql(schema)) === 'PASS', 'Expected canonical schema/RLS/RPC check to pass');
      console.log('PASS PostgreSQL 17 migration history and schema ' + database + '/' + schema);
      await verifyCancellation(database, schema);
      await verifyRoutedCheckout(database, schema);
      verifyLiveDeliveryFix(database, schema);
      await verifyAssignments(database, schema);
      await verifyPromotionApproval(database, schema);
      await verifyDurableAiMaintenance(database, schema);
    }
  } finally {
    if (created) docker(['stop', '--timeout', '5', fixture], 15_000);
  }
}

main().catch(error => {
  console.error(`BLOCKED: ${error.message}`);
  process.exitCode = 1;
});
