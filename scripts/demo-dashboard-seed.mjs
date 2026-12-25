/**
 * Additive, Docker-only dashboard demo fixtures for existing ACTIVE tenants.
 * No provider switch, remote Supabase access, schema migrations or deletion.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { canonicalRoute, dynamicTarget, TARGETS, UUID } from '../docker/three-tier/canonical/contract.mjs';

const marker = '[DEMO DASHBOARD]';
const literal = v => "'" + String(v).replaceAll("'", "''") + "'";
const hash = s => createHash('sha256').update(s).digest('hex');
const number = (store, key, min, max) => min + parseInt(hash(store + ':' + key).slice(0, 8), 16) % (max - min + 1);
function id(store, key) {
  const a = hash('greenplus-dashboard-demo-v1:' + store + ':' + key).slice(0,32);
  return [a.slice(0,8),a.slice(8,12),'4'+a.slice(13,16),'8'+a.slice(17,20),a.slice(20)].join('-');
}
export function resolveTarget(row) {
  const r = canonicalRoute(row, row.store_id);
  const fixed = TARGETS[r.databaseKey];
  if (fixed) return { container: 'greenplus-three-tier-'+fixed.service+'-1', db: fixed.db, schema:r.schema };
  const d = dynamicTarget(row.store_id, row.tier);
  return {container:d.service, db:d.db, schema:d.schema, dynamic:true};
}
export function fixture(row) {
  const store = row.store_id;
  const target = resolveTarget(row);
  const q = '"' + target.schema + '"';
  const s = literal(store);
  const rand = (key,min,max) => number(store,key,min,max);
  const uid = key => literal(id(store,key));
  const counts = {products:rand('products',55,85),orders:rand('orders',50,100),inventory:0,promotions:0};
  counts.inventory = rand('inventory',counts.products,100);
  counts.promotions = rand('promotions',50,counts.products);
  const insert = (table,fields,rows,pk) => {
    if (!rows.length) return '';
    return 'INSERT INTO '+q+'.'+table+' ('+fields.join(',')+') VALUES\n'+rows.map(r=>'('+r.join(',')+')').join(',\n')+'\nON CONFLICT ('+pk+') DO NOTHING;';
  };
  const guard = (table,pk,keys) => {
    if (!keys.length) return '';
    return 'IF EXISTS (SELECT 1 FROM '+q+'.'+table+' WHERE '+pk+' IN ('+keys.map(uid).join(',')+') AND store_id IS DISTINCT FROM '+s+'::uuid) THEN RAISE EXCEPTION \'Demo ID collision in '+table+'\'; END IF;';
  };
  const categories = ['Rau xanh','Trái cây','Thực phẩm khô','Thức uống','Gia vị','Đồ đông lạnh','Sữa và trứng','Đồ ăn nhẹ'];
  const products = [
    ['Cải xanh','Rau muống','Cà rốt','Cà chua','Bắp cải','Khoai tây','Dưa leo','Bí đỏ'],
    ['Táo','Cam','Xoài','Chuối','Bưởi','Thanh long','Ổi','Dưa hấu'],
    ['Gạo lứt','Yến mạch','Đậu xanh','Mì gạo','Bún khô','Hạt sen','Đậu đỏ','Hạt điều'],
    ['Nước cam','Nước dừa','Trà xanh','Nước ép táo','Sữa đậu nành','Trà gừng','Nước khoáng','Cacao'],
    ['Muối biển','Tiêu đen','Nước mắm','Dầu ăn','Bột nghệ','Ớt bột','Đường nâu','Tương ớt'],
    ['Đậu Hà Lan','Ngô ngọt','Khoai đông lạnh','Tôm đông lạnh','Cá phi lê','Đậu bắp','Cá viên','Rau củ mix'],
    ['Sữa tươi','Sữa chua','Trứng gà','Trứng vịt','Phô mai','Bơ lạt','Sữa hạt','Sữa chua uống'],
    ['Bánh gạo','Bánh quy','Hạt rang','Rong biển','Bánh mì','Khoai sấy','Chuối sấy','Bắp rang']
  ];
  const unit = ['kg','kg','gói','chai','gói','gói','hộp','gói'];
  const keys = (prefix,n) => Array.from({length:n},(_,i)=>prefix+i);
  const customerKeys = keys('customer',8);
  const productKeys = keys('product',counts.products);
  const batchKeys = keys('batch',counts.inventory);
  const orderKeys = keys('order',counts.orders);
  const priceKeys = keys('price',counts.inventory);
  const inventoryKeys = keys('inventory',counts.inventory);
  const categoryKeys = keys('cat',categories.length);
  const supplierKeys = keys('supplier',4);
  const promotionKeys = keys('promotion',counts.promotions);
  const orderItems = orderKeys.map((_,i)=>({
    p:rand('order-product'+i,0,counts.products-1),
    qty:rand('qty'+i,1,4), completed:rand('status'+i,1,10)>2,
    day:rand('day'+i,0,29)
  }));
  const sold=Array(counts.inventory).fill(0);
  const price = batchKeys.map((_,i)=>rand('price'+i,12,95)*1000);
  for(const o of orderItems) if(o.completed) sold[o.p]+=o.qty;
  const quantities=batchKeys.map((_,i)=>rand('quantity'+i,15,160));
  const sql = ['BEGIN;', 'SET LOCAL statement_timeout = \'90s\';', 'SET LOCAL lock_timeout = \'8s\';',
    'SELECT pg_advisory_xact_lock(hashtextextended('+s+' || \':dashboard-seed-v1\',0));',
    'DO $guard$ BEGIN IF NOT EXISTS (SELECT 1 FROM '+q+'.stores WHERE store_id='+s+' AND status=\'active\') THEN RAISE EXCEPTION \'Active store profile missing in routed schema\'; END IF;',
    guard('users','user_id',customerKeys),guard('categories','category_id',categoryKeys),guard('suppliers','supplier_id',supplierKeys),guard('products','product_id',productKeys),guard('batches','batch_id',batchKeys),guard('inventory','inventory_id',inventoryKeys),guard('prices','price_id',priceKeys),guard('orders','order_id',orderKeys),guard('order_items','order_item_id',keys('item',counts.orders)),guard('payments','payment_id',keys('payment',counts.orders)),guard('promotions','id',promotionKeys),'END $guard$;',
    insert('users',['user_id','store_id','role_id','name','email','password','status','self_locked'],customerKeys.map((key,i)=>[uid(key),s,'(SELECT role_id FROM '+q+'.roles WHERE is_customer IS TRUE ORDER BY role_id LIMIT 1)',literal(marker+' Khách hàng '+(i+1)),literal('dashboard-'+store+'-'+i+'@greenplus.test'),literal('!disabled-demo-account!'),"'inactive'",'true']),'user_id'),
    insert('categories',['category_id','store_id','name','description'],categoryKeys.map((key,i)=>[uid(key),s,literal(marker+' '+categories[i]),literal(marker)]),'category_id'),
    insert('suppliers',['supplier_id','store_id','name','address','status','description'],supplierKeys.map((key,i)=>[uid(key),s,literal(marker+' Nhà cung cấp '+(i+1)),literal('Địa chỉ minh họa - không giao hàng'),"'approved'",literal(marker)]),'supplier_id'),
    insert('products',['product_id','store_id','category_id','name','description','unit','status'],productKeys.map((key,i)=>{
      const c=i%categories.length; const name=products[c][Math.floor(i/categories.length)%products[c].length];
      return [uid(key),s,uid('cat'+c),literal(marker+' '+name+' '+String(i+1).padStart(2,'0')),literal(marker+' Sản phẩm minh họa'),literal(unit[c]),"'active'"];
    }),'product_id'),
    insert('batches',['batch_id','store_id','product_id','supplier_id','harvest_date','expire_date','quantity','status','import_price'],batchKeys.map((key,i)=>[uid(key),s,uid('product'+(i%counts.products)),uid('supplier'+i%4),'CURRENT_DATE-35','CURRENT_DATE+'+rand('expiry'+i,3,45),quantities[i]+sold[i],"'available'",Math.floor(price[i]*0.65)]),'batch_id'),
    insert('inventory',['inventory_id','store_id','batch_id','quantity_available','quantity_reserved'],inventoryKeys.map((key,i)=>[uid(key),s,uid('batch'+i),quantities[i],0]),'inventory_id'),
    insert('prices',['price_id','store_id','batch_id','price','date','status'],priceKeys.map((key,i)=>[uid(key),s,uid('batch'+i),price[i],'CURRENT_DATE-35',"'active'"]),'price_id'),
    insert('orders',['order_id','store_id','user_id','order_date','created_at','status','total_amount','delivery_address','delivery_fee','note'],orderItems.map((o,i)=>[uid('order'+i),s,uid('customer'+i%8),'now()-interval '+literal(o.day+' days'),'now()-interval '+literal(o.day+' days'),o.completed?"'completed'":"'cancelled'",price[o.p]*o.qty+15000,literal('Địa chỉ DEMO - không giao hàng'),15000,literal(marker+' Lịch sử giả lập, không thực hiện giao hàng/thanh toán')]),'order_id'),
    insert('order_items',['order_item_id','store_id','order_id','product_id','batch_id','quantity','price','note'],orderItems.map((o,i)=>[uid('item'+i),s,uid('order'+i),uid('product'+o.p),uid('batch'+o.p),o.qty,price[o.p],literal(marker)]),'order_item_id'),
    insert('payments',['payment_id','store_id','order_id','method','status','amount','payment_date'],orderItems.map((o,i)=>[uid('payment'+i),s,uid('order'+i),"'cod'",o.completed?"'paid'":"'cancelled'",price[o.p]*o.qty+15000,o.completed?'now()-interval '+literal(o.day+' days'):'NULL']),'payment_id'),
    insert('promotions',['id','store_id','scope','product_id','discount_type','discount_value','start_at','end_at','source','status'],promotionKeys.map((key,i)=>[uid(key),s,"'product'",uid('product'+i),"'percentage'",rand('discount'+i,5,30),"now()-interval '1 hour'","now()+interval '14 days'","'manual'","'active'"]),'id'),'COMMIT;'].join('\n');
  const metricsSql='SELECT json_build_object('+[
    ['products','products',''],['orders','orders',''],['inventory','inventory',''],
    ['active_promotions','promotions'," AND status='active' AND start_at<=now() AND end_at>now()"]
  ].map(([label,t,filter])=>literal(label)+',(SELECT count(*) FROM '+q+'.'+t+' WHERE store_id='+s+filter+')').join(',')+');';
  return {target,counts,sql,metricsSql};
}
function run(args,input) {
  const p=spawnSync('docker',args,{encoding:'utf8',input,timeout:120000,windowsHide:true,maxBuffer:8*1024*1024});
  if(p.error||p.status!==0) throw Error('Docker '+args[0]+' failed: '+(p.stderr?.trim()||p.error?.message||p.status));
  return p.stdout.trim();
}
function psql(t,sql) {
  return run(['exec','-i',t.container,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',t.db],sql);
}
function owner(t,store) {
  const m=JSON.parse(run(['container','inspect',t.container]))[0];
  if(!m.State.Running||m.Config.Labels?.['com.docker.compose.project']!=='greenplus-three-tier'||
    (t.dynamic&&m.Config.Labels?.['com.greenplus.canonical-tenant']!==store))
    throw Error('Container unavailable or ownership mismatch: '+t.container);
}
async function main(){
  const args=process.argv.slice(2);
  const only=args.find(a=>a.startsWith('--store='))?.slice(8);
  if(args.some(a=>a!=='--apply'&&!a.startsWith('--store='))||(only&&!UUID.test(only))) throw Error('Use --apply [--store=UUID], or no arguments for plan');
  if(process.env.CI==='true'||process.env.VERCEL==='1'||process.env.NODE_ENV==='production')throw Error('Local demo only');
  if(!/^(unix:\/\/|npipe:\/\/)/.test(process.env.DOCKER_HOST||run(['context','inspect','--format','{{.Endpoints.docker.Host}}'])))throw Error('Local Docker context required');
  const catalog={container:'greenplus-three-tier-catalog-db-1',db:'greenplus_catalog'};
  owner(catalog);
  const rows=JSON.parse(psql(catalog,"SELECT coalesce(json_agg(t),'[]') FROM (SELECT store_id,tier,slot,status FROM canonical_catalog.tenant_registry WHERE status='ACTIVE' ORDER BY tier,store_id)t;")).filter(r=>!only||r.store_id===only);
  if(!rows.length)throw Error('No matching ACTIVE tenants');
  const plans=rows.map(row=>({row,...fixture(row)}));
  console.table(plans.map(({row,target,counts})=>({store:row.store_id,tier:row.tier,schema:target.schema,...counts})));
  if(!args.includes('--apply')){console.log('Plan only. Add --apply to insert DEMO records.');return;}
  // Preflight each target before changing any store.
  for(const p of plans){owner(p.target,p.row.store_id);const q='"'+p.target.schema+'"';if(psql(p.target,"SELECT count(*) FROM "+q+".stores WHERE store_id="+literal(p.row.store_id)+" AND status='active';")!=='1')throw Error('Missing active business profile: '+p.row.store_id);}
  let failed=0;
  for(const p of plans){
    try{
      psql(p.target,p.sql);
      console.log('PASS',p.row.store_id,p.row.tier,psql(p.target,p.metricsSql));
    }catch(e){failed++;console.error('BLOCKED',p.row.store_id,e.message);}
  }
  if(failed)process.exitCode=1;
  else console.log('DONE. Refresh Docker dashboard. Existing rows retained; no external payments or delivery calls made.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('BLOCKED:',e.message);process.exitCode=1;});
