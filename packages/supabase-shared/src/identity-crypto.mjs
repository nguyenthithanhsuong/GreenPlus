import {createHmac,createCipheriv,createDecipheriv,randomBytes,timingSafeEqual,pbkdf2} from 'node:crypto';
import {promisify} from 'node:util';
const derive=promisify(pbkdf2);
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(bytes){let bits=0,value=0,out='';for(const b of bytes){value=(value<<8)|b;bits+=8;while(bits>=5){out+=alphabet[(value>>>(bits-5))&31];bits-=5;}}if(bits)out+=alphabet[(value<<(5-bits))&31];return out;}
export function newTotpSecret(){return base32(randomBytes(20));}
function unbase32(secret){let bits=0,value=0;const out=[];for(const c of secret){const n=alphabet.indexOf(c);if(n<0)throw Error('Invalid secret');value=(value<<5)|n;bits+=5;if(bits>=8){out.push((value>>>(bits-8))&255);bits-=8;}}return Buffer.from(out);}
export function totp(secret,step){const b=Buffer.alloc(8);b.writeBigUInt64BE(BigInt(step));const h=createHmac('sha1',unbase32(secret)).update(b).digest();return String((h.readUInt32BE(h[h.length-1]&15)&0x7fffffff)%1000000).padStart(6,'0');}
export function matchingStep(secret,code,now=Date.now()){if(typeof code!=='string'||!/^\d{6}$/.test(code))return null;const step=Math.floor(now/30000);for(const s of [step,step-1,step+1])if(timingSafeEqual(Buffer.from(totp(secret,s)),Buffer.from(code)))return s;return null;}
function key(){const k=process.env.GREENPLUS_MFA_ENCRYPTION_KEY;if(!/^[a-f0-9]{64}$/i.test(k||''))throw Error('MFA encryption key unavailable');return Buffer.from(k,'hex');}
export function seal(value){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key(),iv);const enc=Buffer.concat([c.update(value,'utf8'),c.final()]);return [iv,c.getAuthTag(),enc].map(b=>b.toString('base64url')).join('.');}
export function unseal(value){const [iv,tag,enc]=value.split('.').map(v=>Buffer.from(v,'base64url'));const d=createDecipheriv('aes-256-gcm',key(),iv);d.setAuthTag(tag);return Buffer.concat([d.update(enc),d.final()]).toString('utf8');}
export async function hashPassword(password){const salt=randomBytes(16).toString('hex');return 'pbkdf2$210000$'+salt+'$'+(await derive(password,salt,210000,64,'sha512')).toString('hex');}
export async function verifyPassword(password,stored){if(typeof password!=='string'||password.length>1024||typeof stored!=='string')return false;const [algo,rounds,salt,hex]=stored.split('$');const n=Number(rounds);if(algo!=='pbkdf2'||!Number.isInteger(n)||n<10000||n>1000000||! /^[a-f0-9]{32}$/i.test(salt||'')||! /^[a-f0-9]{128}$/i.test(hex||''))return false;return timingSafeEqual(await derive(password,salt,n,64,'sha512'),Buffer.from(hex,'hex'));}
