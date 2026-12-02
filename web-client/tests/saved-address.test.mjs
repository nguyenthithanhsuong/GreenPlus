import test from 'node:test';import assert from 'node:assert/strict';
import {readOwnedAddress} from '../backend/modules/addresses/saved-address.mjs';
const user='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222';
function db(data,error=null){const filters=[];const query={select(){return this;},eq(k,v){filters.push([k,v]);return this;},maybeSingle(){return {data,error};}};return {filters,from(t){assert.equal(t,'gp_customer_addresses');return query;}};}
test('shipping quote and checkout share owner-scoped stored address and ignore browser coordinates',async()=>{
 const row={id,user_id:user,address:'Đường Nguyễn Huệ, Quận 1, Hồ Chí Minh',latitude:10.77,longitude:106.70};const f=db(row);const result=await readOwnedAddress(f,user,id);assert.deepEqual(f.filters,[['id',id],['user_id',user]]);assert.deepEqual(result,{address:row.address,latitude:row.latitude,longitude:row.longitude});
 await assert.rejects(readOwnedAddress(db({...row,user_id:id}),user,id),e=>e.status===404);await assert.rejects(readOwnedAddress(db({...row,latitude:95}),user,id),e=>e.status===422);await assert.rejects(readOwnedAddress(db(null),user,id),e=>e.status===404);await assert.rejects(readOwnedAddress(db(row),user,'bad'),e=>e.status===400);
});
