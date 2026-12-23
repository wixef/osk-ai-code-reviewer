import http from 'node:http';import fs from 'node:fs/promises';import {fileURLToPath} from 'node:url';import {review,importPR} from './provider.mjs';
const port=Number(process.env.PORT||8787);const root=new URL('../docs/',import.meta.url);
const assets={'/':'index.html','/index.html':'index.html','/app.mjs':'app.mjs','/core.mjs':'core.mjs','/fixtures.mjs':'fixtures.mjs','/style.css':'style.css','/test-logs.json':'test-logs.json','/icon.svg':'icon.svg'};
const contentTypes={html:'text/html; charset=utf-8',mjs:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',json:'application/json',svg:'image/svg+xml'};
const send=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data))};
let active=false,last=0;
const server=http.createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'");
  res.setHeader('X-Content-Type-Options','nosniff');
  if(req.method==='GET'&&assets[path]){const f=assets[path];res.writeHead(200,{'Content-Type':contentTypes[f.split('.').pop()]});res.end(await fs.readFile(new URL(f,root)));return}
  if(req.method==='GET'&&path==='/api/status')return send(res,200,{live:Boolean(process.env.OPENROUTER_API_KEY),local:true});
  if(req.method!=='POST'||!['/api/review','/api/import'].includes(path))return send(res,404,{error:'Not found'});
  if(req.headers.origin&&!['http://127.0.0.1:'+port,'http://localhost:'+port].includes(req.headers.origin))return send(res,403,{error:'Local origin required'});
  if(req.headers['content-type']?.split(';')[0]!=='application/json')return send(res,415,{error:'JSON required'});
  if(Number(req.headers['content-length']||0)>70000)return send(res,413,{error:'Request too large'});
  const chunks=[];let bytes=0;
  for await(const chunk of req.iterator({destroyOnReturn:false})){bytes+=chunk.length;if(bytes>70000){req.resume();return send(res,413,{error:'Request too large'})}chunks.push(chunk)}
   let input;try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{return send(res,400,{error:'Invalid JSON'})}
   if(!input||typeof input!=='object'||Array.isArray(input))return send(res,400,{error:'JSON object required'});
   if(input.authorized!==true)return send(res,400,{error:'Explicit consent required'});
   if(path==='/api/review'&&typeof input.diff!=='string')return send(res,400,{error:'Diff must be text'});
   if(path==='/api/import'&&typeof input.url!=='string')return send(res,400,{error:'Enter public GitHub PR URL'});
   if(active||Date.now()-last<1500)return send(res,429,{error:'One request at a time; retry shortly.'});
   active=true;last=Date.now();
   try{
   if(path==='/api/import')return send(res,200,{diff:await importPR(input.url)});
   return send(res,200,await review(input.diff));
  }finally{active=false;}
 }catch(e){if(!res.headersSent)send(res,e.status||400,{error:e.message||'Request failed'})}
});
server.listen(port,'127.0.0.1',()=>console.log('OSK AI Code Reviewer listening on http://127.0.0.1:'+port));
