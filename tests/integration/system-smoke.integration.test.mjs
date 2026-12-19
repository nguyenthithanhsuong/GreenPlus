import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {parseArguments,runSystemSmoke} from '../../scripts/testing/system-smoke.mjs';
async function withServer(handler,callback){
 const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');
 try{return await callback(`http://127.0.0.1:${server.address().port}`);}
 finally{await new Promise((ok,fail)=>{server.close(err=>err?fail(err):ok());server.closeAllConnections?.();});}
}
const handler=app=>(req,res)=>{
 if(req.url==='/api/health'){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({status:'ok',service:'web-'+app}));return;}
 if(req.url==='/login'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<html>Login</html>');return;}
 if(['/api/auth/me','/api/shipper/deliveries','/api/support/inquiries','/api/users'].includes(req.url)){res.writeHead(401);res.end('unauthorized');return;}
 res.writeHead(404);res.end('missing');
};
const args=origin=>['--admin',origin,'--manager',origin,'--client',origin,'--shipper',origin];
test('system smoke checks four distinct HTTP services and auth boundaries',async()=>{
 await withServer(handler('admin'),async admin=>withServer(handler('manager'),async manager=>
  withServer(handler('shipper'),async shipper=>withServer(handler('client'),async client=>{
   const report=await runSystemSmoke(parseArguments(['--admin',admin,'--manager',manager,'--shipper',shipper,'--client',client]));
   assert.equal(report.total,15);assert.equal(report.passed,15);assert.equal(report.failed,0);
  }))));
});
test('smoke rejects remote insecure origins and URLs containing credentials',()=>{
 assert.throws(()=>parseArguments(['--client','https://example.org']),/Remote smoke/);
 assert.throws(()=>parseArguments(['--allow-remote','--client','http://example.org']),/HTTPS/);
 assert.throws(()=>parseArguments(['--allow-remote','--client','https://user:secret@example.org']),/Invalid smoke/);
});
test('smoke fails closed when health schema or auth boundary is wrong',async()=>{
 await withServer((req,res)=>{
  if(req.url==='/api/health'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({status:'error'}));}
  else{res.writeHead(200);res.end('unsafe');}
 },async origin=>assert.equal((await runSystemSmoke(parseArguments(args(origin)))).failed,11));
});
test('smoke never transmits credentials or performs mutations',async()=>{
 const seen=[];
 await withServer((req,res)=>{seen.push({method:req.method,headers:req.headers});handler('admin')(req,res);},async origin=>{
  await runSystemSmoke(parseArguments(args(origin)));
 });
 assert.equal(seen.length,15);assert.ok(seen.every(x=>x.method==='GET'&&!x.headers.authorization&&!x.headers.cookie));
});
