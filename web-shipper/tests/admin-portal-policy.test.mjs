import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shipperPortalRole } from '../src/lib/shipper-shared-auth.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('only matching Shipper or Admin role and DB flag permitted',()=>{
 assert.equal(shipperPortalRole({role_name:'Admin',is_admin:true}),'admin');
 assert.equal(shipperPortalRole([{role_name:'Shipper',is_shipper:true}]),'shipper');
 for(const role of ['manager','employee','customer','admin','shipper']) assert.equal(shipperPortalRole({role_name:role}),null);
 assert.equal(shipperPortalRole({role_name:'manager',is_admin:true,is_shipper:true}),null);
 assert.equal(shipperPortalRole(null),null);
});
test('portal authentication retains actual MFA role and registry scope',()=>{
 const auth=read('src/server/shipper-auth.ts');
 assert.match(auth,/enforceTotp\(db,user.user_id,role,otp\)/);
 assert.match(auth,/registerSession\(db,token,user.user_id,"shipper",28800\)/);
 assert.match(auth,/sessionIsActive\(shipperDb\(\),token,userId,"shipper"\)/);
 assert.match(auth,/data.status !== "active"/);
});
test('Admin preview cannot execute delivery, GPS, availability, or Shipper AI operations',()=>{
 const d=read('src/server/shipper-deliveries.ts');
 assert.match(d,/if \(user.role_name === "admin"\) return \[\]/);
 assert.match(d,/updateShipperDelivery[\s\S]*?requireDeliveryOperator\(user\)/);
 assert.match(d,/getShipperMapDetails[\s\S]*?requireDeliveryOperator\(user\)/);
 for(const f of ['src/server/ai-actor.ts','src/app/api/shipper/deliveries/[orderId]/position/route.ts','src/app/api/shipper/availability/route.ts','src/app/api/auth/me/route.ts','src/app/api/auth/change-password/route.ts']) assert.match(read(f),/requireDeliveryOperator\(user\)/);
 assert.match(read('src/server/shipper-auth.ts'),/user.role_name !== "shipper"[\s\S]*?403/);
});
