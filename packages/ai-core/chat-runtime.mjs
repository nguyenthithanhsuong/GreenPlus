import {serverlessChat} from './serverless-ai.mjs';
import {callAiService,AiUnavailableError} from './ai-client.mjs';
export async function runChat(payload,{remote=callAiService}={}){
 if(payload.level==='low')return serverlessChat(payload);
 try{return await remote('chat',payload,{timeoutMs:14000});}
 catch(error){if(!(error instanceof AiUnavailableError))throw error;return {...await serverlessChat({...payload,level:'low'}),degraded:true,level:payload.level};}
}
