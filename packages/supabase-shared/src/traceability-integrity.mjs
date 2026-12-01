import {createHmac,timingSafeEqual} from 'node:crypto';
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function key(){const value=process.env.GREENPLUS_QR_INTEGRITY_KEY;if(!value||!(/^[a-f0-9]{64}$/i.test(value)))throw Object.assign(new Error('QR integrity unavailable'),{status:503});return Buffer.from(value,'hex');}
function canonical(batch){const ids=['store_id','batch_id','product_id','supplier_id'].map(k=>batch[k]);if(ids.some(x=>typeof x!=='string'||!uuid.test(x))||typeof batch.harvest_date!=='string'||typeof batch.expire_date!=='string')throw new TypeError('Invalid traceability record');return JSON.stringify(['greenplus-qr-v1',...ids.map(x=>x.toLowerCase()),batch.harvest_date,batch.expire_date]);}
export function traceChecksum(batch){return createHmac('sha256',key()).update(canonical(batch)).digest('hex');}
export function createTraceQr(batch){return new URLSearchParams({product_id:batch.product_id,batch_id:batch.batch_id,v:'1',checksum:traceChecksum(batch)}).toString();}
export function verifyTraceQr(batch,checksum,version){if(checksum==null&&version==null)return 'legacy_unverified';if(version!=='1'||typeof checksum!=='string'||!(/^[a-f0-9]{64}$/i.test(checksum)))return 'invalid';return timingSafeEqual(Buffer.from(checksum,'hex'),Buffer.from(traceChecksum(batch),'hex'))?'verified':'invalid';}
