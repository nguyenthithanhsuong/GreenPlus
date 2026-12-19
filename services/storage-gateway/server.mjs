/** S3 gateway for GreenPlus public media; private bucket never exposed to anonymous reads. */
import { createServer } from 'node:http';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { s3Headers } from './s3.mjs';
export const BUCKETS=Object.freeze({'Product-Image':'gp-product-image','Category-Image':'gp-category-image','User_Images':'gp-user-images','Post-Attachment':'gp-post-attachment','product-images':'gp-product-images','private-files':'gp-private-files'});
export const MAX_BYTES=50*1024*1024;
const allowedTypes=new Set(['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm']);
const validKey=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function mediaPath(bucket,path){if(!Object.hasOwn(BUCKETS,bucket)||typeof path!=='string'||path.length>240||!path.split('/').every(s=>/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(s)&&s!=='.'&&s!=='..'))throw Error('Invalid object path');return '/'+BUCKETS[bucket]+'/'+path;}
function validMedia(bytes,type){if(!allowedTypes.has(type))return false;switch(type){case 'image/png':return bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'));case 'image/jpeg':return bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex'));case 'image/gif':return ['GIF87a','GIF89a'].includes(bytes.subarray(0,6).toString());case 'image/webp':return bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP';case 'video/mp4':return bytes.subarray(4,8).toString()==='ftyp';case 'video/webm':return bytes.subarray(0,4).equals(Buffer.from('1a45dfa3','hex'));default:return false;}}
export function uploadToken(key,bucket,path,now=Date.now()){if(!validKey(key)||bucket==='private-files')throw Error('Invalid signing config');mediaPath(bucket,path);const value=Buffer.from(JSON.stringify({bucket,path,exp:now+300000})).toString('base64url');return value+'.'+createHmac('sha256',key).update('upload:'+value).digest('base64url');}
function verifyUpload(key,token,bucket,path,now){try{if(typeof token!=='string'||token.length>1024)return false;const [payload,sig,...rest]=token.split('.');if(rest.length||!eq(sig,createHmac('sha256',key).update('upload:'+payload).digest('base64url')))return false;const t=JSON.parse(Buffer.from(payload,'base64url').toString());return t.bucket===bucket&&t.path===path&&t.exp>now&&t.exp<=now+300000;}catch{return false;}}
function json(res,status,body){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(body));}
async function bounded(req,limit){const length=Number(req.headers['content-length']??0);if(length>limit)throw Error('Too large');let total=0;const chunks=[];for await(const chunk of req){total+=chunk.length;if(total>limit)throw Error('Too large');chunks.push(chunk);}return Buffer.concat(chunks);}
export function createStorageGateway({access,secret,key,fetcher=fetch,s3Origin='http://storage:8333',now=Date.now,origins=['http://localhost:3000', 'http://localhost:3001', 'http://localhost:3002', 'http://localhost:3003', 'http://localhost:3100', 'http://localhost:3101', 'http://localhost:3102', 'http://localhost:3103', 'http://127.0.0.1:3000', 'http://127.0.0.1:3001', 'http://127.0.0.1:3002', 'http://127.0.0.1:3003', 'http://127.0.0.1:3100', 'http://127.0.0.1:3101', 'http://127.0.0.1:3102', 'http://127.0.0.1:3103', 'http://admin.localhost:8080', 'http://manager.localhost:8080', 'http://shipper.localhost:8080', 'http://client.localhost:8080']}){
 if(![access,secret,key].every(validKey)||new Set([access,secret,key]).size!==3||!['http://storage:8333','http://127.0.0.1:8333'].includes(s3Origin))throw Error('Invalid S3 gateway configuration');
 const extraOrigins=String(process.env.GREENPLUS_STORAGE_ALLOWED_ORIGINS??'').split(',').map(x=>x.trim()).filter(x=>/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(x));
 const allowedOrigins=new Set([...origins,...extraOrigins]);
 const host=new URL(s3Origin).host;
 async function s3(method,path,bytes=Buffer.alloc(0),extra={}){return fetcher(s3Origin+path,{method,headers:{...s3Headers({method,path,body:bytes,access,secret,date:new Date(now()),host}),...extra},body:method==='PUT'?bytes:undefined,redirect:'error',signal:AbortSignal.timeout(30000)});}
 async function bucketReady(bucket){const path='/'+BUCKETS[bucket];let r=await s3('HEAD',path);if(r.ok)return;if(r.status!==404)throw Error('S3 bucket check failed');r=await s3('PUT',path);if(!r.ok){const again=await s3('HEAD',path);if(!again.ok)throw Error('S3 bucket creation failed');}}
 return createServer(async(req,res)=>{try{
  // Use original path before URL normalization; reject traversal / percent encoding in pathname only.
  const raw=req.url??'';const rawPath=raw.split('?')[0];if(rawPath.includes('%')||rawPath.includes('\\')||rawPath.split('/').some(s=>s==='.'||s==='..'))return json(res,400,{error:'Invalid path'});
  const u=new URL(raw,'http://localhost'),trusted=eq(req.headers['x-greenplus-storage-key'],key),origin=req.headers.origin;
  if(req.method==='GET'&&u.pathname==='/health')return json(res,200,{status:'live'});
  if(req.method==='GET'&&u.pathname==='/ready'){if(!trusted)return json(res,401,{error:'Unauthorized'});const r=await s3('GET','/');if(!r.ok)return json(res,503,{error:'S3 unavailable'});return json(res,200,{status:'ready'});}
  const m=/^\/v1\/(public|private|objects|sign|signed)\/([^/]+)\/(.+)$/.exec(u.pathname);if(!m)return json(res,404,{error:'Unknown path'});const [,kind,bucket,path]=m;let object;try{object=mediaPath(bucket,path);}catch{return json(res,400,{error:'Invalid object path'});}
  if(kind==='signed'){
   if(!origin||!allowedOrigins.has(origin))return json(res,403,{error:'Origin denied'});res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');if(req.method==='OPTIONS'){res.writeHead(204,{'Access-Control-Allow-Methods':'PUT, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Access-Control-Max-Age':'60'});return res.end();}
  }
  if(kind==='sign'&&req.method==='POST'){if(!trusted||bucket==='private-files')return json(res,403,{error:'Denied'});return json(res,200,{token:uploadToken(key,bucket,path,now())});}
  if(kind==='objects'&&req.method==='DELETE'){
   if(!trusted)return json(res,401,{error:'Unauthorized'});
   const r=await s3('DELETE',object);if(!r.ok&&r.status!==404)return json(res,503,{error:'Object delete failed'});return json(res,200,{deleted:r.status!==404,path,bucket});
  }
  if((kind==='objects'||kind==='signed')&&req.method==='PUT'){
   if(kind==='objects'?!trusted:!verifyUpload(key,u.searchParams.get('token'),bucket,path,now()))return json(res,401,{error:'Unauthorized'});
   const type=String(req.headers['content-type']??'').split(';')[0].toLowerCase();let bytes;try{bytes=await bounded(req,MAX_BYTES);}catch{return json(res,413,{error:'File too large'});}if(!bytes.length||(bucket!=='private-files'&&!validMedia(bytes,type)))return json(res,415,{error:'Unsupported file content'});
   await bucketReady(bucket);const r=await s3('PUT',object,bytes,{'Content-Type':bucket==='private-files'?'application/octet-stream':type,'If-None-Match':'*'});if(!r.ok)return json(res,r.status===412||r.status===409?409:503,{error:'Object upload failed'});return json(res,201,{path,bucket});
  }
  if(['public','private'].includes(kind)&&['GET','HEAD'].includes(req.method)){
   if(kind==='private'&&!trusted||kind==='public'&&bucket==='private-files'||kind==='private'&&bucket!=='private-files')return json(res,403,{error:'Denied'});
   const r=await s3(req.method,object);if(!r.ok)return json(res,r.status===404?404:503,{error:'Object unavailable'});const type=r.headers.get('content-type')?.split(';')[0];if(kind==='public'&&!allowedTypes.has(type))return json(res,415,{error:'Unsupported file content'});
   const size=Number(r.headers.get('content-length')??0);if(size>MAX_BYTES)return json(res,413,{error:'Object too large'});
   const headers={'Content-Type':kind==='private'?'application/octet-stream':type,'Cache-Control':kind==='private'?'no-store':'public, max-age=300','X-Content-Type-Options':'nosniff','Content-Disposition':kind==='private'?'attachment':'inline','Content-Security-Policy':"default-src 'none'; sandbox",'Accept-Ranges':'bytes'};if(req.method==='HEAD'){res.writeHead(200,headers);return res.end();}
   const bytes=Buffer.from(await r.arrayBuffer());if(bytes.length>MAX_BYTES)return json(res,413,{error:'Object too large'});
   const rangeHeader=req.headers.range;
   if(kind==='public'&&typeof rangeHeader==='string'){
    const rm=/^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if(rm){
     const start=rm[1]===''?Math.max(0,bytes.length-Number(rm[2])):Number(rm[1]);
     const end=rm[1]===''?bytes.length-1:(rm[2]===''?bytes.length-1:Math.min(bytes.length-1,Number(rm[2])));
     if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||start>=bytes.length||end<start){res.writeHead(416,{'Content-Range':`bytes */${bytes.length}`});return res.end();}
     const slice=bytes.subarray(start,end+1);
     res.writeHead(206,{...headers,'Content-Range':`bytes ${start}-${end}/${bytes.length}`,'Content-Length':slice.length});return res.end(slice);
    }
   }
   res.writeHead(200,{...headers,'Content-Length':bytes.length});return res.end(bytes);
  }
  return json(res,405,{error:'Operation not supported'});
 }catch{if(!res.headersSent)json(res,503,{error:'Storage unavailable'});else res.end();}});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const config=JSON.parse(readFileSync('/run/secrets/gp-storage-http.json','utf8'));if(process.getuid?.()===0){process.setgid('node');process.setuid('node');}createStorageGateway(config).listen(8340,'0.0.0.0');}
