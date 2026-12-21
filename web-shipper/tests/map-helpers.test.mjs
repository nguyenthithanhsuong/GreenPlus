import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validPoint,haversineKm,convertOsrmResponse,checkedStorePickupConflict} from '../src/lib/map-helpers.mjs';

const point={lat:10.82,lng:106.63};
test('coordinate validator rejects malformed and out of range positions',()=>{
  assert.equal(validPoint(point),true);
  for(const invalid of [null,undefined,{}, {lat:'10.82',lng:106.63},{lat:NaN,lng:1},{lat:91,lng:2},{lat:0,lng:181}])
    assert.equal(validPoint(invalid),false);
});
test('haversine distance is zero at the same point, symmetric and never a travel route',()=>{
  const another={lat:10.78,lng:106.70};
  assert.equal(haversineKm(point,point),0);
  assert.ok(Math.abs(haversineKm(point,another)-haversineKm(another,point))<1e-9);
  assert.ok(haversineKm(point,another)>0);
  assert.equal(haversineKm(point,null),null);
});
test('routing data requires valid OSRM geometry and travel units',()=>{
  const good={code:'Ok',routes:[{distance:5700,duration:530,geometry:{coordinates:[[106.63,10.82],[106.70,10.78]]}}]};
  assert.deepEqual(convertOsrmResponse(good),{points:[point,{lat:10.78,lng:106.70}],distanceMeters:5700,durationSeconds:530});
  assert.equal(convertOsrmResponse({...good,code:'NoRoute'}),null);
  assert.equal(convertOsrmResponse({code:'Ok',routes:[{distance:1,duration:1,geometry:{coordinates:[[999,99],[1,1]]}}]}),null);
  assert.equal(convertOsrmResponse({code:'Ok',routes:[{distance:NaN,duration:1,geometry:{coordinates:[[1,1],[2,2]]}}]}),null);
});
test('map routes authorize the assigned shipper, not the supplied store_id',()=>{
  const read=(path)=>readFileSync(new URL(path,import.meta.url),'utf8');
  const map=read('../src/app/api/shipper/deliveries/[orderId]/map/route.ts');
  const demo=read('../src/app/api/shipper/deliveries/[orderId]/demo-route/route.ts');
  const service=read('../src/server/shipper-deliveries.ts');
  for(const source of [map,demo]){
    assert.match(source,/requireShipper/);
    assert.match(source,/getShipperMapDetails/);
    assert.doesNotMatch(source,/localhost:300[012]|GREENPLUS_SHIPPER_API_BASE_URL/);
  }
  assert.match(service,/\.eq\((['"])employee_id\1,\s*user\.user_id\)/);
  assert.match(service,/stores\.has\(row\.store_id!\)/);
  assert.match(service,/scoped\(row\)/);
  assert.match(demo,/process\.env\.NODE_ENV\s*!==\s*(['"])development\1/);
  assert.match(demo,/get\((['"])origin\1\)/);
});
test('Web dashboard opens map inside Shipper, not external Google Maps',()=>{
  const src=readFileSync(new URL('../src/frontend/dashboard/Dashboard.tsx',import.meta.url),'utf8');
  assert.match(src,/DeliveryMapPanel/);
  assert.match(src,/setMapOrder\(item\.order_id\)/);
  assert.doesNotMatch(src,/google\.com\/maps\/search/);
});

test('database coordinates: preserve 0012 numeric values, never invent a missing destination', async () => {
  const {databasePoint} = await import('../src/lib/map-helpers.mjs');
  assert.deepEqual(databasePoint('10.8512451', '106.7549023'), {lat: 10.8512451, lng: 106.7549023});
  assert.deepEqual(databasePoint(10.8512451, 106.7549023), {lat: 10.8512451, lng: 106.7549023});
  assert.equal(databasePoint(null, null), null);
  assert.equal(databasePoint('', '106.75'), null);
  assert.equal(databasePoint('not a number', '106.75'), null);
  assert.equal(databasePoint('91', '106.75'), null);
});

test('Docker map detail hides a pickup point when the canonical scope reports conflicting store coordinates',()=>{
  const store={store_id:'store-1',latitude:'10.82',longitude:'106.63'};
  assert.deepEqual(checkedStorePickupConflict(store,false),{pickup:point,warning:null});
  const conflict=checkedStorePickupConflict(store,true);
  assert.equal(conflict.pickup,null);
  assert.match(conflict.warning,/trùng với cửa hàng khác/);
});

test('map fetch reads actual order coordinates and never draws a fake straight-line route', () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
  const service = read('../src/server/shipper-deliveries.ts');
  const map = read('../src/frontend/map/MapCanvas.tsx');
  const panel = read('../src/frontend/map/DeliveryMapPanel.tsx');
  // Additional contact/time fields must not invalidate the coordinate contract.
  for (const field of ['delivery_address', 'delivery_latitude', 'delivery_longitude', 'total_amount', 'store_id']) {
    assert.ok(service.includes(field), `Delivery read model retains ${field}`);
  }
  assert.match(service, /const\s+dropoff\s*=\s*databasePoint\(\s*row\.orders\?\.delivery_latitude\s*,\s*row\.orders\?\.delivery_longitude\s*,?\s*\)/);
  assert.match(service, /\.eq\((['"])employee_id\1,\s*user\.user_id\)/);
  assert.match(map, /\{\s*road\s*&&\s*road\.length\s*>\s*1\s*&&\s*(?:\(\s*)?<Polyline\b/);
  assert.doesNotMatch(map, /:pickup&&dropoff\?<Polyline/);
  assert.match(panel, /validPoint\(body\.dropoff\)/);
  assert.match(panel, /road=\{route\?\.points \?\? null\}/);
  assert.doesNotMatch(panel, /demo-route|tryDemoRoute|OSRM thử nghiệm/);
});


test('external navigation URL uses valid destination coordinates only', async () => {
  const {googleMapsNavigationUrl} = await import('../src/lib/map-helpers.mjs');
  assert.equal(googleMapsNavigationUrl(null), null);
  assert.equal(googleMapsNavigationUrl({lat: 999, lng: 106}), null);
  const href = googleMapsNavigationUrl({lat: 10.82, lng: 106.63});
  const url = new URL(href);
  assert.equal(url.origin, 'https://www.google.com');
  assert.equal(url.searchParams.get('api'), '1');
  assert.equal(url.searchParams.get('destination'), '10.82,106.63');
  assert.equal(url.searchParams.get('travelmode'), 'driving');
});

test('delivery navigation follows the work stage and never restarts a completed job', async () => {
  const {deliveryNavigationTarget} = await import('../src/lib/map-helpers.mjs');
  assert.equal(deliveryNavigationTarget('assigned'), 'pickup');
  assert.equal(deliveryNavigationTarget('picked_up'), 'dropoff');
  assert.equal(deliveryNavigationTarget('delivering'), 'dropoff');
  for (const status of ['delivered','cancelled','',null,undefined]) assert.equal(deliveryNavigationTarget(status), null);
});

test('current-device navigation and store-to-customer preview remain distinct for either vehicle', async () => {
  const {googleMapsNavigationUrl} = await import('../src/lib/map-helpers.mjs');
  const destination={lat:10.78,lng:106.70};
  for (const travelMode of ['two-wheeler','driving']) {
    const navigation=new URL(googleMapsNavigationUrl(destination,null,{travelMode}));
    assert.equal(navigation.searchParams.has('origin'),false);
    assert.equal(navigation.searchParams.get('dir_action'),'navigate');
    assert.equal(navigation.searchParams.get('travelmode'),travelMode);
    const preview=new URL(googleMapsNavigationUrl(destination,point,{travelMode,navigate:false}));
    assert.equal(preview.searchParams.get('origin'),'10.82,106.63');
    assert.equal(preview.searchParams.has('dir_action'),false);
    assert.equal(preview.searchParams.get('destination'),'10.78,106.7');
  }
  assert.equal(googleMapsNavigationUrl(destination,null,{travelMode:'invalid'}),null);
});
