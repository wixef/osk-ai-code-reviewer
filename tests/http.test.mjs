import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {FIXTURES} from '../docs/fixtures.mjs';
// No provider credentials: prove local HTTP validation without contacting third parties.
test('HTTP entry point rejects malformed JSON, bad types, missing consent, origins, oversized requests and explicit provider failures',async()=>{
 const listener=createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));
 const child=spawn(process.execPath,['src/server.mjs'],{env:{...process.env,OPENROUTER_API_KEY:'',PORT:String(port)},stdio:['ignore','pipe','pipe']});
 try{
  await Promise.race([once(child.stdout,'data'),new Promise((_,reject)=>setTimeout(()=>reject(Error('server did not start')),4000))]);
  const endpoint='http://127.0.0.1:'+port;
  const post=async(body,headers={},path='/api/review')=>{
   const r=await fetch(endpoint+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body});
   return [r.status,(await r.json()).error]
  };
  assert.deepEqual(await post('not json'),[400,'Invalid JSON']);
  for(const body of ['null','[]','42','"text"','false'])assert.deepEqual(await post(body),[400,'JSON object required']);
  assert.deepEqual(await post('{}'),[400,'Explicit consent required']);
  assert.deepEqual(await post('{"authorized":true,"diff":42}'),[400,'Diff must be text']);
  assert.deepEqual(await post('{"authorized":true,"url":false}',{},'/api/import'),[400,'Enter public GitHub PR URL']);
  assert.deepEqual(await post('{}',{Origin:'https://example.test'}),[403,'Local origin required']);
  assert.deepEqual(await post('x'.repeat(70001)),[413,'Request too large']);
  const payload=JSON.stringify({authorized:true,diff:FIXTURES[0].diff});
  assert.deepEqual(await post(payload),[503,'OpenRouter key is not configured on server.']);
  assert.deepEqual(await post(payload),[429,'One request at a time; retry shortly.']);
  await new Promise(r=>setTimeout(r,1600));
  const invalid=await post(JSON.stringify({authorized:true,diff:'bogus'}));assert.equal(invalid[0],400);assert.match(invalid[1],/Unexpected line/);
 }finally{child.kill();await once(child,'exit').catch(()=>{})}
});
