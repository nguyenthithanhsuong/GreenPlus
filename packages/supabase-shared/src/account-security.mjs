// Server-only. Raw credentials and bearer tokens must never be logged.
import {createHash,createHmac} from 'node:crypto';
export const tokenHash = token => createHash('sha256').update(token).digest('hex');
export function normalizeLoginEmail(value) {
 if(typeof value!=='string') throw Object.assign(new Error('Invalid credentials'),{status:400});
 const email=value.trim().toLowerCase();
 if(email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw Object.assign(new Error('Invalid credentials'),{status:400});
 return email;
}
export async function consumeLoginAttempt(db,email) {
 const secret=process.env.AUTH_HANDOFF_SECRET||process.env.AUTH_SESSION_SECRET;
 if(!secret || Buffer.byteLength(secret)<32) { console.warn('[GreenPlus auth] AUTH_SIGNING_SECRET_MISSING_OR_SHORT'); throw Object.assign(new Error('Authentication unavailable'),{status:503}); }
 const key=createHmac('sha256',secret).update('login:'+normalizeLoginEmail(email)).digest('hex');
 const {data,error}=await db.rpc('gp_login_limit',{p_key:key});
 if(error) { console.warn('[GreenPlus auth] AUTH_RATE_LIMIT_RPC_UNAVAILABLE'); throw Object.assign(new Error('Authentication unavailable'),{status:503}); }
 if(data!==true) throw Object.assign(new Error('Too many login attempts; try again later'),{status:429});
}
export async function registerSession(db,token,userId,portal,ttlSeconds) {
 const {error}=await db.from('gp_sessions').insert({token_hash:tokenHash(token),user_id:userId,portal,expires_at:new Date(Date.now()+ttlSeconds*1000).toISOString()});
 if(error) { console.warn('[GreenPlus auth] AUTH_SESSION_STORAGE_UNAVAILABLE'); throw Object.assign(new Error('Session storage unavailable'),{status:503}); }
}
export async function sessionIsActive(db,token,userId,portal) {
 let q=db.from('gp_sessions').select('token_hash').eq('token_hash',tokenHash(token)).eq('user_id',userId).is('revoked_at',null).gt('expires_at',new Date().toISOString());
 if(portal) q=q.eq('portal',portal);
 const {data,error}=await q.maybeSingle();
 if(error) throw new Error('Session verification unavailable');
 return !!data;
}
export async function revokeSession(db,token) {
 const {error}=await db.from('gp_sessions').update({revoked_at:new Date().toISOString()}).eq('token_hash',tokenHash(token)).is('revoked_at',null);
 if(error) throw new Error('Session revocation unavailable');
}
export function cookieToken(request,name) {
 try { return decodeURIComponent((request.headers.get('cookie')||'').match(new RegExp('(?:^|;\\s*)'+name+'=([^;]+)'))?.[1]||''); } catch {return '';}
}

/** Native cookie is authoritative for browsers. Bearer remains supported for cookie-less clients. */
export function customerSessionToken(request) {
 const header=request.headers.get('cookie')||'';
 if (/(?:^|;\s*)gp_customer_auth=/.test(header)) return cookieToken(request,'gp_customer_auth').trim();
 const auth=request.headers.get('authorization')||'';
 return auth.toLowerCase().startsWith('bearer ')?auth.slice(7).trim():'';
}
