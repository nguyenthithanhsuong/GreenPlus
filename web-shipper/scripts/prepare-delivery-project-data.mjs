// Deliberately local and insert-only for existing data. No migrations or UI changes.
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parseEnv} from 'node:util';
import {hashPassword,verifyPassword} from '../../packages/supabase-shared/src/identity-crypto.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const args=new Set(process.argv.slice(2));
if(!args.has('--local')||[...args].some(x=>!['--local','--apply'].includes(x))||process.env.CI==='true'||process.env.NODE_ENV==='production'||process.env.VERCEL==='1')throw Error('Use --local [--apply] only in local development');
const env=parseEnv(readFileSync(resolve(root,'web-shipper/.env.local'),'utf8'));
const api=new URL(env.SUPABASE_URL||env.NEXT_PUBLIC_SUPABASE_URL);
if(api.href!=='http://127.0.0.1:54321/')throw Error('Refusing any database other than the known loopback Supabase');
const driver=resolve(root,'.cache/multi-store-tools/node_modules/pg/lib/index.js');
if(!existsSync(driver))throw Error('Local pg tooling missing; application dependencies must not be changed');
const {default:pg}=await import(pathToFileURL(driver).href);
const data=JSON.parse(readFileSync(new URL('./delivery-project-data.json',import.meta.url),'utf8'));
const out=resolve(root,'artifacts/shipper-project-data');mkdirSync(out,{recursive:true});
const sid='f3000000-0000-4000-8000-000000000001';
const id=(family,n)=>`${family}0000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const userId=n=>id('f310',n+1);
const ident=s=>{if(!/^[a-z][a-z0-9_]*$/.test(s))throw Error('Invalid identifier');return '"'+s+'"';};
const db=new pg.Client({host:'127.0.0.1',port:54322,database:'postgres',user:'postgres',password:process.env.GREENPLUS_LOCAL_DB_PASSWORD||'postgres',connectionTimeoutMillis:5000,query_timeout:60000,application_name:'greenplus-shipper-project-data-v1'});
const one=async(sql,params)=>(await db.query(sql,params)).rows[0];
const establishedAt=new Date(Date.now()-3*86400000).toISOString();
const insert=async(table,row)=>{if(['users','stores','products','suppliers','carts'].includes(table))row={created_at:establishedAt,...row};const keys=Object.keys(row);await db.query(`INSERT INTO public.${ident(table)} (${keys.map(ident).join(',')}) VALUES (${keys.map((_,i)=>'$'+(i+1)).join(',')})`,Object.values(row));};
const summary=async()=>({store:(await one('SELECT store_id,name,address,latitude,longitude FROM public.stores WHERE store_id=$1',[sid])),orders:(await db.query(`SELECT o.order_id,d.delivery_id,d.status,o.status AS order_status,u.name AS customer,o.delivery_address,o.delivery_latitude,o.delivery_longitude,o.total_amount,p.status AS payment_status FROM public.orders o JOIN public.deliveries d USING(order_id) JOIN public.users u ON u.user_id=o.user_id JOIN public.payments p USING(order_id) WHERE o.store_id=$1 ORDER BY d.delivery_id`,[sid])).rows});
try{
 await db.connect();
 const server=await one(`SELECT current_database() AS db,current_user AS actor,current_setting('server_version_num')::int AS version,(SELECT count(*)::int FROM supabase_migrations.schema_migrations WHERE version IN ('0011','0017','0025')) AS migrations`);
 if(server.db!=='postgres'||server.actor!=='postgres'||server.version<170000||server.version>=180000||server.migrations!==3)throw Error('Unexpected local schema');
 await db.query("BEGIN ISOLATION LEVEL SERIALIZABLE; SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='60s'; SET LOCAL TIME ZONE 'Asia/Ho_Chi_Minh'");
 await db.query("SELECT pg_advisory_xact_lock(hashtext('greenplus-shipper-project-data-v1'))");
 if(await one('SELECT store_id FROM public.stores WHERE store_id=$1',[sid])){
  if(!existsSync(resolve(out,'manifest.local.json')))throw Error('Reserved ID already exists without this dataset manifest; refusing collision');
  const manifest=JSON.parse(readFileSync(resolve(out,'manifest.local.json'),'utf8'));
  if(manifest.version!==data.version||manifest.storeId!==sid)throw Error('Dataset identity mismatch');
  const current=await summary();await db.query('ROLLBACK');console.log(JSON.stringify({mode:'already-present',message:'Preserved current data, including manual delivery progress',...current}));
 }else{
  const password=process.env.GREENPLUS_PROJECT_PASSWORD;
  if(!password||password.length<12||password.length>128||!/[A-Z]/.test(password)||!/[a-z]/.test(password)||!/[0-9]/.test(password)||!/[\W_]/.test(password))throw Error('Set GREENPLUS_PROJECT_PASSWORD: 12–128 characters, upper/lower/digit/symbol');
  const hash=await hashPassword(password);if(!await verifyPassword(password,hash))throw Error('Password hash verification failed');
  const roles=(await db.query('SELECT * FROM public.roles')).rows;
  const role=name=>{const rows=roles.filter(r=>r.role_name===name&&!r.is_admin);if(rows.length!==1)throw Error('Ambiguous role');return rows[0].role_id;};
  const tables=(await db.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows.map(x=>x.tablename);
  await db.query('CREATE TEMP TABLE gp_shipper_before(table_name text,row_data jsonb) ON COMMIT DROP');
  for(const table of tables)await db.query(`INSERT INTO gp_shipper_before SELECT $1,to_jsonb(t) FROM public.${ident(table)} t`,[table]);
  const before=(await db.query('SELECT table_name,count(*)::int AS count FROM gp_shipper_before GROUP BY table_name ORDER BY table_name')).rows;
  const source=(await db.query(`SELECT p.*,c.name AS category_name,c.description AS category_description,c.image_url AS category_image,(SELECT pr.price FROM public.batches b JOIN public.prices pr USING(batch_id) WHERE b.product_id=p.product_id AND pr.store_id=p.store_id AND pr.status='active' ORDER BY pr.date DESC,pr.price_id DESC LIMIT 1) AS price FROM public.products p JOIN public.categories c USING(category_id) WHERE p.store_id='c0000000-0000-4000-8000-000000000001' AND p.status='active' AND p.name=ANY($1::text[]) ORDER BY p.name`,[data.products])).rows;
  if(source.length!==data.products.length||source.some(p=>!p.image_url||Number(p.price)<=0))throw Error('Incomplete source product catalogue');
  const store=data.store;
  const fullStoreAddress=[store.address,store.ward,store.city].join(', ');
  await insert('users',{user_id:userId(0),role_id:role('manager'),name:data.accounts[0].name,email:data.accounts[0].email,password:hash,phone:data.accounts[0].phone,address:fullStoreAddress,status:'active'});
  await insert('stores',{store_id:sid,name:store.name,description:'Rau củ và trái cây theo mùa. Nhận hàng tại khu vực chợ Tân Định.',address:store.address,ward:store.ward,district:null,city:store.city,phone:data.accounts[0].phone,email:'tandinh@greenplus.local',manager_id:userId(0),status:'active',latitude:store.latitude,longitude:store.longitude,opening_time:'07:00',closing_time:'21:00'});
  await insert('tenant_storage_registry',{store_id:sid,storage_tier:'regular',storage_provider:'supabase-postgres',storage_key:'primary',provisioning_state:'ready'});
  for(let i=1;i<data.accounts.length;i++){
   const a=data.accounts[i],place=i>=2?data.places[i-2]:null;
   await insert('users',{user_id:userId(i),role_id:role(a.role),name:a.name,email:a.email,password:hash,phone:a.phone,address:place?.address||fullStoreAddress,status:'active',store_id:a.role==='shipper'?sid:null,latitude:place?.latitude||null,longitude:place?.longitude||null});
   if(place)await insert('gp_customer_addresses',{id:id('f320',i),user_id:userId(i),label:place.label,address:place.address,latitude:place.latitude,longitude:place.longitude,is_default:true});
  }
  const members=await one('SELECT count(*)::int AS n FROM public.store_members WHERE store_id=$1 AND status=\'active\'',[sid]);
  if(members.n!==2)throw Error('Manager/shipper membership missing');
  await insert('suppliers',{supplier_id:id('f330',1),store_id:sid,name:'Nguồn rau củ Tân Định',address:fullStoreAddress,status:'approved',description:'Nguồn rau củ, trái cây được tiếp nhận và kiểm tra tại điểm tập kết Tân Định.'});
  const categories=new Map(),products=new Map();
  for(let i=0;i<source.length;i++){
   const p=source[i];
   if(!categories.has(p.category_id)){
    const cid=id('f340',categories.size+1);categories.set(p.category_id,cid);
    await insert('categories',{category_id:cid,store_id:sid,name:p.category_name,description:p.category_description||p.category_name,image_url:p.category_image||p.image_url});
   }
   const pid=id('f350',i+1),bid=id('f360',i+1);products.set(p.name,{pid,bid,price:Number(p.price)});
   await insert('products',{product_id:pid,store_id:sid,category_id:categories.get(p.category_id),name:p.name,description:p.description||p.name,unit:p.unit,image_url:p.image_url,status:'active'});
   await db.query(`INSERT INTO public.batches(batch_id,store_id,product_id,supplier_id,harvest_date,expire_date,created_at,quantity,qr_code,status,import_price) VALUES($1,$2,$3,$4,CURRENT_DATE-2,CURRENT_DATE+$5::int,CURRENT_DATE-2,100,$6,'available',$7)`,[bid,sid,pid,id('f330',1),p.unit==='bó'?3:12,bid,Math.round(Number(p.price)*0.6)]);
   await insert('inventory',{inventory_id:id('f370',i+1),store_id:sid,batch_id:bid,quantity_available:100,quantity_reserved:0});
   await db.query(`INSERT INTO public.prices(price_id,store_id,batch_id,price,date,status) VALUES($1,$2,$3,$4,CURRENT_DATE-2,'active')`,[id('f380',i+1),sid,bid,p.price]);
   await insert('inventory_transactions',{transaction_id:id('f390',i+1),store_id:sid,batch_id:bid,type:'import',quantity:100,note:'Tiếp nhận hàng tại điểm tập kết Tân Định',created_at:new Date(Date.now()-2*86400000).toISOString()});
  }
  const orders=[];
  for(let i=0;i<data.orders.length;i++){
   const spec=data.orders[i],place=data.places[spec.place],uid=userId(spec.customer),cart=id('f3a0',i+1);
   await insert('carts',{cart_id:cart,user_id:uid,store_id:sid});
   for(let j=0;j<spec.items.length;j++){
    const [name,qty]=spec.items[j];await insert('cart_items',{cart_item_id:id('f3b0',i*10+j+1),cart_id:cart,store_id:sid,product_id:products.get(name).pid,quantity:qty,note:j===0?'Đóng gói riêng theo loại sản phẩm':null});
   }
   const checkout=await one('SELECT public.checkout_cart($1::uuid,$2::uuid,$3,$4,$5::numeric,$6,$7) AS result',[uid,sid,data.version+'-'+(i+1),place.address,spec.fee,spec.note,'cod']);
   const oid=checkout.result.order_id;
   await db.query(`UPDATE public.orders SET delivery_latitude=$2,delivery_longitude=$3,order_date=now()-($4::int*interval '1 minute'),created_at=now()-($4::int*interval '1 minute') WHERE order_id=$1 AND store_id=$5`,[oid,place.latitude,place.longitude,spec.minutesAgo,sid]);
   for(const status of ['confirmed','preparing','delivering'])await db.query('UPDATE public.orders SET status=$2,updated_at=CURRENT_DATE WHERE order_id=$1 AND store_id=$3',[oid,status,sid]);
   const did=id('f3c0',i+1);
   await insert('deliveries',{delivery_id:did,order_id:oid,store_id:sid,employee_id:userId(1),status:'assigned',note:'Kiểm tra đúng mã đơn và điểm nhận trước khi giao.'});
   if(spec.status!=='assigned')await db.query(`UPDATE public.deliveries SET status='picked_up',pickup_time=now()-($2::int*interval '1 minute') WHERE delivery_id=$1`,[did,Math.max(5,spec.minutesAgo-15)]);
   if(['delivering','delivered'].includes(spec.status))await db.query("UPDATE public.deliveries SET status='delivering' WHERE delivery_id=$1",[did]);
   if(spec.status==='delivered'){
    await db.query(`UPDATE public.payments SET status='paid',payment_date=now()-interval '1 day' WHERE order_id=$1 AND store_id=$2 AND method='cod'`,[oid,sid]);
    await db.query(`UPDATE public.inventory i SET quantity_reserved=i.quantity_reserved-x.qty,last_updated=now() FROM (SELECT batch_id,sum(quantity)::int qty FROM public.order_items WHERE order_id=$1 AND store_id=$2 GROUP BY batch_id) x WHERE i.batch_id=x.batch_id AND i.store_id=$2 AND i.quantity_reserved>=x.qty`,[oid,sid]);
    for(let j=0;j<spec.items.length;j++){const [name,qty]=spec.items[j];await insert('inventory_transactions',{transaction_id:id('f3d0',i*10+j+1),store_id:sid,batch_id:products.get(name).bid,type:'export',quantity:qty,note:'Xuất giao đơn '+oid,created_at:new Date(Date.now()-86400000).toISOString()});}
    await db.query(`UPDATE public.deliveries SET status='delivered',delivery_time=now()-interval '1 day' WHERE delivery_id=$1`,[did]);
   }
   orders.push({orderId:oid,deliveryId:did,customer:data.accounts[spec.customer].name,initialStatus:spec.status});
  }
  const totals=await one(`SELECT count(*)::int AS n FROM public.orders o WHERE o.store_id=$1 AND (o.total_amount<>(SELECT coalesce(sum(i.quantity*i.price),0) FROM public.order_items i WHERE i.order_id=o.order_id)+o.delivery_fee OR NOT EXISTS(SELECT 1 FROM public.payments p WHERE p.order_id=o.order_id AND p.store_id=o.store_id AND p.amount=o.total_amount))`,[sid]);
  const invalid=await one(`SELECT count(*)::int AS n FROM public.deliveries d JOIN public.orders o USING(order_id) WHERE d.store_id=$1 AND (d.store_id<>o.store_id OR d.employee_id<>$2 OR (d.status='delivered' AND o.status<>'completed') OR (d.status<>'delivered' AND o.status<>'delivering') OR o.delivery_latitude IS NULL OR o.delivery_longitude IS NULL)`,[sid,userId(1)]);
  const stocks=await one(`SELECT count(*)::int AS n FROM public.inventory i JOIN public.batches b USING(batch_id) WHERE i.store_id=$1 AND (i.quantity_available<0 OR i.quantity_reserved<0 OR i.quantity_reserved<>(SELECT coalesce(sum(oi.quantity),0) FROM public.order_items oi JOIN public.deliveries d USING(order_id) WHERE oi.batch_id=i.batch_id AND d.status<>'delivered') OR i.quantity_available+i.quantity_reserved+(SELECT coalesce(sum(oi.quantity),0) FROM public.order_items oi JOIN public.deliveries d USING(order_id) WHERE oi.batch_id=i.batch_id AND d.status='delivered')<>b.quantity)`,[sid]);
  if(totals.n||invalid.n||stocks.n)throw Error('Data consistency verification failed');
  const additions={};
  for(const table of tables){
   const lost=await one(`SELECT count(*)::int AS n FROM (SELECT row_data FROM gp_shipper_before WHERE table_name=$1 EXCEPT SELECT to_jsonb(t) FROM public.${ident(table)} t) x`,[table]);
   if(lost.n)throw Error('Existing rows changed in '+table+'; rolling back');
   const rows=(await db.query(`SELECT to_jsonb(t) AS row FROM public.${ident(table)} t EXCEPT SELECT row_data FROM gp_shipper_before WHERE table_name=$1`,[table])).rows.map(r=>r.row);
   if(rows.length)additions[table]=rows;
  }
  const current=await summary();
  const manifest={version:data.version,createdAt:new Date().toISOString(),storeId:sid,provenance:data.provenance,oldRowsPreserved:true,before,orders,addedRows:additions};
  const mode=args.has('--apply')?'applied':'rollback-preview';
  if(args.has('--apply')){
   // Save recovery material before COMMIT; a failure here rolls the transaction back.
   writeFileSync(resolve(out,'manifest.local.json'),JSON.stringify(manifest,null,2),{mode:0o600});
   writeFileSync(resolve(out,'credentials.local.json'),JSON.stringify({password,accounts:data.accounts.map((a,i)=>({email:a.email,role:a.role,name:a.name,userId:userId(i)}))},null,2),{mode:0o600});
  }
  await db.query(args.has('--apply')?'COMMIT':'ROLLBACK');
  writeFileSync(resolve(out,args.has('--apply')?'result.json':'preview.json'),JSON.stringify({mode,existingRows:'preserved',...current,additions:Object.fromEntries(Object.entries(additions).map(([t,rows])=>[t,rows.length]))},null,2));
  console.log(JSON.stringify({mode,existingRows:'preserved',...current}));
 }
}catch(error){await db.query('ROLLBACK').catch(()=>{});console.error(error.message);process.exitCode=1;}finally{await db.end();}
