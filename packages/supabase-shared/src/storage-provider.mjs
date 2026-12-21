/** Server-only media provider. Never put its key in NEXT_PUBLIC_* or browser code. */
import { selectBackend } from './backend-provider.mjs';
import { canonicalBridgeHeaders } from './canonical-client.mjs';
const publicBuckets=new Set(['Product-Image','Category-Image','User_Images','Post-Attachment','product-images']);
const isLoopback=h=>h==='127.0.0.1'||h==='localhost';
function validate(bucket,path){if(!publicBuckets.has(bucket)||typeof path!=='string'||path.length>240||!path.split('/').filter(Boolean).every(s=>/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(s)&&s!=='.'&&s!=='..')||path.startsWith('/')||path.includes('//')||!path)throw Error('Invalid media path');}
function endpoint(env){
  const configuredInternal=env.GREENPLUS_STORAGE_INTERNAL_URL?.trim();
  let internal=env.GREENPLUS_DOCKER_CONTAINER==='true'?'http://storage-gateway:8340':'http://127.0.0.1:8340';
  if(configuredInternal){
    const iu=new URL(configuredInternal);
    if(iu.username||iu.password||iu.search||iu.hash||(iu.protocol!=='https:'&&!(iu.protocol==='http:'&&(isLoopback(iu.hostname)||iu.hostname==='storage-gateway'))))
      throw Error('Invalid Docker Storage internal origin');
    internal=iu.origin+iu.pathname.replace(/\/$/,'');
  }else if(env.VERCEL==='1'){
    throw Error('Vercel Docker mode requires HTTPS GREENPLUS_STORAGE_INTERNAL_URL');
  }
  const publicUrl=new URL(env.GREENPLUS_STORAGE_PUBLIC_ORIGIN||'http://localhost:8340');
  const pubPath=publicUrl.pathname.replace(/\/$/,'');
  if(publicUrl.username||publicUrl.password||publicUrl.search||publicUrl.hash||publicUrl.protocol!=='https:'&&!(publicUrl.protocol==='http:'&&isLoopback(publicUrl.hostname)&&publicUrl.port==='8340'))throw Error('Invalid media public origin');
  if(!/^[a-f0-9]{64}$/.test(env.GREENPLUS_STORAGE_HTTP_KEY??''))throw Error('Missing Docker Storage credentials');
  return {internal,publicBase:publicUrl.origin+pubPath,key:env.GREENPLUS_STORAGE_HTTP_KEY,bridge:canonicalBridgeHeaders(env)};
}
export function createDockerStorage(env=process.env,fetcher=fetch){const {internal,publicBase,key,bridge}=endpoint(env);const auth={'x-greenplus-storage-key':key,...bridge};return {from(bucket){if(!publicBuckets.has(bucket))throw Error('Unknown public media bucket');const pathFor=(kind,path)=>{validate(bucket,path);return `/v1/${kind}/${bucket}/${path}`;};return {
 async upload(path,file,options={}){try{if(options.upsert)throw Error('Overwriting media is unsupported');if(!(file instanceof Blob)||file.size>50*1024*1024||file.size===0)throw Error('Invalid media file');const r=await fetcher(internal+pathFor('objects',path),{method:'PUT',headers:{...auth,'Content-Type':options.contentType||file.type||'application/octet-stream'},body:file,redirect:'error',signal:AbortSignal.timeout(60000)});if(!r.ok)throw Error('Docker Storage rejected upload');return {data:{path,id:path,fullPath:`${bucket}/${path}`},error:null};}catch{return {data:null,error:{message:'Docker Storage upload unavailable'}};}},
 getPublicUrl(path){return {data:{publicUrl:publicBase+pathFor('public',path)}};},
 async createSignedUploadUrl(path){try{const r=await fetcher(internal+pathFor('sign',path),{method:'POST',headers:auth,redirect:'error',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('Signing unavailable');const {token}=await r.json();if(typeof token!=='string'||token.length>1024||!token.includes('.'))throw Error('Invalid token');return {data:{path,token,signedUrl:publicBase+pathFor('signed',path)+'?token='+encodeURIComponent(token)},error:null};}catch{return {data:null,error:{message:'Docker Storage signing unavailable'}};}},
 async remove(paths){try{const list=Array.isArray(paths)?paths:[paths];const deleted=[];for(const path of list){const r=await fetcher(internal+pathFor('objects',path),{method:'DELETE',headers:auth,redirect:'error',signal:AbortSignal.timeout(10000)});if(!r.ok&&r.status!==404)throw Error('Docker Storage delete rejected');deleted.push({name:path});}return {data:deleted,error:null};}catch{return {data:null,error:{message:'Docker Storage delete unavailable'}};}}
 };}};}
export function storageFor(client,env=process.env){return selectBackend(env)==='docker-multitenant'?createDockerStorage(env):client.storage;}
export function dockerSignedUploadUrl(data,env=process.env){return selectBackend(env)==='docker-multitenant'?data.signedUrl:undefined;}

export async function dockerStorageReady(env=process.env,fetcher=fetch){
  const {internal,key,bridge}=endpoint(env);
  const response=await fetcher(internal+'/ready',{headers:{...bridge,'x-greenplus-storage-key':key},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
  return response.ok&&(await response.json())?.status==='ready';
}
