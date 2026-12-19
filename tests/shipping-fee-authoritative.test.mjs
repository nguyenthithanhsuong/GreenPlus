import {readFileSync} from 'node:fs';
import test from 'node:test';import assert from 'node:assert/strict';
import {normalizeShippingConfig,quoteShipping,distanceKm} from '../packages/location/shipping-fee.mjs';
test('shipping fee is computed on server and never provided by browser',()=>{
 const store={latitude:10.8,longitude:106.7}, to={latitude:10.81,longitude:106.71};
 const fee=quoteShipping(null,store,to);
 assert.equal(fee.currency,'VND');assert.ok(fee.fee>=15000);assert.ok(fee.distance_km>0);
 assert.equal(quoteShipping(null,null,to).fee,15000);
});
test('store fee configuration validation, zero discount and distance bounds',()=>{
 assert.throws(()=>normalizeShippingConfig({per_km:-1},{strict:true}));
 assert.throws(()=>normalizeShippingConfig({unexpected:'x'},{strict:true}));
 assert.equal(quoteShipping({free_from:50000},null,null,{cartSubtotal:50000}).fee,0);
 assert.throws(()=>quoteShipping({max_radius_km:1},{latitude:10.8,longitude:106.7},{latitude:11.2,longitude:107.1}));
 assert.equal(distanceKm(null,null),null);
});

test('ordered distance bands charge progressively and reject invalid rules', async () => {
 const {quoteRoutedShipping} = await import('../packages/location/shipping-fee.mjs');
 const config={distance_bands:[{up_to_km:2,per_km:1000},{up_to_km:4,per_km:2000}],per_km:3000};
 const point={latitude:10.8,longitude:106.7};
 const quote=distance=>quoteRoutedShipping(config,point,point,{endpoint:'https://routing.fixture',fetcher:async()=>Response.json({code:'Ok',routes:[{distance}]})});
 assert.equal((await quote(2000)).fee,17000);
 assert.equal((await quote(4000)).fee,21000);
 assert.equal((await quote(5000)).fee,24000);
 assert.throws(()=>normalizeShippingConfig({distance_bands:[{up_to_km:2,per_km:1},{up_to_km:1,per_km:1}]}));
 assert.throws(()=>normalizeShippingConfig({max_radius_km:3,distance_bands:[{up_to_km:4,per_km:1}]}));
 assert.throws(()=>normalizeShippingConfig({distance_bands:[{up_to_km:2,per_km:-1}]}));
});

test('admin shipping settings exposes and accurately describes promotion-aware free threshold',()=>{
 const ui=readFileSync(new URL('../web-admin/src/app/settings/shipping/page.tsx',import.meta.url),'utf8');
 const api=readFileSync(new URL('../web-admin/src/app/api/settings/shipping/route.ts',import.meta.url),'utf8');
 assert.match(ui,/\['free_from','Miễn phí từ tổng tiền hàng \(VND\)'/);
 assert.match(ui,/config\.free_from/);
 assert.doesNotMatch(ui,/chưa được áp dụng tự động/);
 assert.match(api,/normalizeShippingConfig\(body\.config,\{strict:true\}\)/);
 const config=normalizeShippingConfig({free_from:50000},{strict:true});
 assert.equal(config.free_from,50000);
 assert.equal(quoteShipping(config,null,null,{cartSubtotal:50000}).fee,0);
 assert.ok(quoteShipping(config,null,null,{cartSubtotal:49999}).fee>0);
});
