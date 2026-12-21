/** Only authenticated server code attaches the address and route to this payload. */
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export function checkoutIntent(input = {}) {
  const {cartItemIds,productId,quantity,itemNote,idempotencyKey,note,expectedTotal}=input;
  if (cartItemIds!==undefined && productId!==undefined) throw new TypeError('Ambiguous checkout intent');
  if (idempotencyKey!==undefined && (typeof idempotencyKey!=='string'||! /^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey))) throw new TypeError('Invalid checkout key');
  if (note!==undefined && (typeof note!=='string'||note.length>500)) throw new TypeError('Invalid checkout note');
  if (expectedTotal!==undefined && (typeof expectedTotal!=='number'||!Number.isFinite(expectedTotal)||expectedTotal<0||expectedTotal>99999999.99)) throw new TypeError('Invalid expected total');
  const common={idempotency_key:idempotencyKey,note:note??'',expected_total:expectedTotal};
  if(cartItemIds!==undefined){
    if(!Array.isArray(cartItemIds)||cartItemIds.length<1||cartItemIds.length>100||cartItemIds.some(id=>typeof id!=='string'||!UUID.test(id))||new Set(cartItemIds.map(id=>id.toLowerCase())).size!==cartItemIds.length)throw new TypeError('Invalid selected cart items');
    return {...common,mode:'selected',item_ids:cartItemIds};
  }
  if(productId!==undefined){
    if(typeof productId!=='string'||!UUID.test(productId)||!Number.isInteger(quantity)||quantity<1||quantity>999||itemNote!==undefined&&itemNote!==null&&(typeof itemNote!=='string'||itemNote.length>250))throw new TypeError('Invalid buy-now request');
    return {...common,mode:'buy-now',product:productId,quantity,item_note:itemNote??null};
  }
  if(quantity!==undefined||itemNote!==undefined)throw new TypeError('Invalid cart intent');
  return {...common,mode:'cart'};
}
export function routedRequest(intent,address,{preview=false,route=null}={}){
  return {...intent,address:address.address,latitude:address.latitude,longitude:address.longitude,preview,route};
}
export function routeSnapshot(quote,origin){
  if(!origin||!Number.isFinite(quote.distance_km)||quote.distance_kind!=='road_route')throw new TypeError('Verified road route required');
  return {meters:quote.distance_meters??quote.distance_km*1000,origin_latitude:origin.latitude,origin_longitude:origin.longitude};
}
