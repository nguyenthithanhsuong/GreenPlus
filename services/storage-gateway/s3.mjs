import {createHash,createHmac} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex');
const hmac=(k,s)=>createHmac('sha256',k).update(s).digest();
export function s3Headers({method,path,body,access,secret,date,host='127.0.0.1:8333'}){
 const amz=date.toISOString().replace(/[:-]|\.\d{3}/g,'');const day=amz.slice(0,8),region='us-east-1',scope=`${day}/${region}/s3/aws4_request`,hash=sha(body),signed='host;x-amz-content-sha256;x-amz-date';
 const canonical=[method,path,'',`host:${host}\nx-amz-content-sha256:${hash}\nx-amz-date:${amz}\n`,signed,hash].join('\n');
 const toSign=['AWS4-HMAC-SHA256',amz,scope,sha(canonical)].join('\n');
 const key=hmac(hmac(hmac(hmac('AWS4'+secret,day),region),'s3'),'aws4_request');
 const sig=hmac(key,toSign).toString('hex');
 return {'x-amz-content-sha256':hash,'x-amz-date':amz,Authorization:`AWS4-HMAC-SHA256 Credential=${access}/${scope}, SignedHeaders=${signed}, Signature=${sig}`};
}
