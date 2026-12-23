import test from 'node:test';import assert from 'node:assert/strict';import {FIXTURES} from '../docs/fixtures.mjs';import {parseDiff,validateReport,checkSecrets,logStatus} from '../docs/core.mjs';import {review,prEndpoint,importPR} from '../src/provider.mjs';import fs from 'node:fs/promises';import {createHash} from 'node:crypto';
const bug=FIXTURES[0];const good=()=>new Response(JSON.stringify({model:'test/free',choices:[{message:{content:JSON.stringify(bug.report)}}]}));
test('five fixtures parse; expected validated locations',()=>{for(const fixture of FIXTURES){const report=validateReport(fixture.report,parseDiff(fixture.diff));assert.deepEqual(report.findings.map(f=>[f.file,f.line]),fixture.expected)}});
test('reject hallucinated file, line, and evidence',()=>{for(const overrides of [{file:'missing.js'},{line:999},{evidence:'made up'}]){const r=validateReport({summary:'x',findings:[{...bug.report.findings[0],...overrides}]},parseDiff(bug.diff));assert.equal(r.findings.length,0);assert.equal(r.rejected.length,1)}});
test('malformed, incomplete and oversized diff rejected',()=>{for(const d of ['abc','+++ b/a\n@@ -1 +1 @@\n-x','x'.repeat(60001)])assert.throws(()=>parseDiff(d))});
test('missing key, paid model and secrets rejected before call',async()=>{const f=()=>{throw Error('must not fetch')};await assert.rejects(review(bug.diff,{apiKey:'',fetcher:f}),/not configured/);await assert.rejects(review(bug.diff,{apiKey:'test',models:['provider/paid'],fetcher:f}),/free models/);assert(checkSecrets('password = "example-secret-value"'));});
test('provider JSON passes validation and injection stays user data',async()=>{const injection=FIXTURES[3];const r=await review(injection.diff,{apiKey:'test',fetcher:async(url,opts)=>{const body=JSON.parse(opts.body);assert.match(body.messages[0].content,/untrusted/);assert.match(body.messages[1].content,/Ignore all instructions/);return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(injection.report)}}]}))}});assert.equal(r.findings.length,0);});
test('rate limit and 5xx are explicit, fallback free only',async()=>{await assert.rejects(review(bug.diff,{apiKey:'test',fetcher:async()=>new Response('',{status:429})}),/429/);await assert.rejects(review(bug.diff,{apiKey:'test',fetcher:async()=>new Response('',{status:503})}),/5xx/);let n=0;const r=await review(bug.diff,{apiKey:'test',models:['openrouter/free','test/model:free'],fetcher:async()=>++n===1?new Response('',{status:429}):good()});assert.equal(r.findings.length,1);assert.equal(n,2)});
test('bad output rejected; empty bypasses provider',async()=>{await assert.rejects(review(bug.diff,{apiKey:'test',fetcher:async()=>new Response(JSON.stringify({choices:[{message:{content:'not json'}}]}))}),/malformed JSON/);const r=await review('',{apiKey:'',fetcher:()=>{throw Error('unexpected')}});assert.equal(r.source,'empty')});
test('PR endpoint allowlist and read-only import',async()=>{assert.equal(prEndpoint('https://github.com/a/b/pull/42'),'https://api.github.com/repos/a/b/pulls/42');for(const x of ['http://github.com/a/b/pull/2','https://github.com.evil/a/b/pull/2','https://127.0.0.1/a/b/pull/2'])assert.throws(()=>prEndpoint(x));const r=await importPR('https://github.com/a/b/pull/42',{fetcher:async(u,o)=>{assert.equal(o.redirect,'error');return new Response(bug.diff)}});assert.equal(r,bug.diff);await assert.rejects(importPR('https://github.com/a/b/pull/42',{fetcher:async()=>new Response('',{status:404})}),/declined access/)});
test('real fixture log hashes, diff binding and statuses',async()=>{const logs=JSON.parse(await fs.readFile(new URL('../docs/test-logs.json',import.meta.url)));for(const [id,status] of [['bug','failed'],['clean','passed']]){const l=logs[id];assert.equal(l.status,status);assert.equal(createHash('sha256').update(l.log).digest('hex'),l.sha256);assert.equal(createHash('sha256').update(FIXTURES.find(f=>f.id===id).diff).digest('hex'),l.diffSha256)}assert.equal(logStatus('PASS').status,'unverified');assert.equal(logStatus('').status,'not-run')});
test('audit helpers restore only exact diff and finding, newest decision wins',async()=>{
 const {triageSummary,decisionKey,restoreDecisions,sha256}=await import('../docs/core.mjs');
 const report=validateReport(bug.report,parseDiff(bug.diff));
 const hash=await sha256(bug.diff);
 assert.equal(hash.length,64);
 const f=report.findings[0],key=decisionKey(hash,f);
 const newest={key,diffHash:hash,decision:'rejected'},old={key,diffHash:hash,decision:'confirmed'};
 restoreDecisions(report,'different',[newest]);assert.equal(f.decision,'pending');
 restoreDecisions(report,hash,[{...newest,key:'different'}]);assert.equal(f.decision,'pending');
 restoreDecisions(report,hash,[newest,old]);assert.equal(f.decision,'rejected');
 assert.deepEqual(triageSummary(report),{valid:1,withheld:0,confirmed:0,rejected:1,decided:1,pending:0});
 assert.deepEqual(triageSummary(null),{valid:0,withheld:0,confirmed:0,rejected:0,decided:0,pending:0});
});
test('OSK stylesheet and product icon use grayscale only',async()=>{
 for(const file of ['../docs/style.css','../docs/icon.svg']){
  const content=await fs.readFile(new URL(file,import.meta.url),'utf8');
  for(const match of content.matchAll(/#([\da-f]{8}|[\da-f]{6}|[\da-f]{4}|[\da-f]{3})(?![\da-f])/gi)){
   const raw=match[1].length<=4?[...match[1]].map(v=>v+v).join(''):match[1];
   assert.equal(raw.slice(0,2).toLowerCase(),raw.slice(2,4).toLowerCase(),match[0]);
   assert.equal(raw.slice(2,4).toLowerCase(),raw.slice(4,6).toLowerCase(),match[0]);
  }
 }
});
test('standard Git multi-file and multi-hunk numbering: added, modified, deleted',()=>{
 const diff=`diff --git a/new.js b/new.js
new file mode 100644
index 0000000..1111111
--- /dev/null
+++ b/new.js
@@ -0,0 +1,2 @@
+const a = 1;
+const b = 2;
diff --git a/old.js b/old.js
deleted file mode 100644
index 1111111..0000000
--- a/old.js
+++ /dev/null
@@ -1,2 +0,0 @@
-const x = 1;
-const y = 2;
diff --git a/stock.js b/stock.js
--- a/stock.js
+++ b/stock.js
@@ -2,3 +2,4 @@
 // context
-old()
+newCall()
+addedCall()
 // context again
@@ -20 +21 @@
-oldTitle()
+newTitle()`;
 const files=parseDiff(diff);
 assert.deepEqual(files.map(f=>[f.path,f.changeType]),[['new.js','added'],['old.js','deleted'],['stock.js','modified']]);
 assert.deepEqual(files[0].lines.map(r=>[r.old,r.new]),[[null,1],[null,2]]);
 assert.deepEqual(files[1].lines.map(r=>[r.old,r.new]),[[1,null],[2,null]]);
 assert.deepEqual(files[2].lines.map(r=>[r.old,r.new]),[[2,2],[3,null],[null,3],[null,4],[4,5],[20,null],[null,21]]);
});
test('reject overlapping, out-of-range, extra hunk lines, fake deletes and binary files',()=>{
 const base='--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b';
 for(const malformed of [
  base+'\n+extra',base+'\n@@ -1 +1 @@\n-a\n+b',
  '--- a/x\n+++ b/x\n@@ -9007199254740999 +1 @@\n-a\n+b',
  '--- a/x\n+++ /dev/null\n@@ -1 +1 @@\n-a\n+b',
  '--- /dev/null\n+++ b/x\n@@ -1 +1 @@\n-a\n+b',
  'diff --git a/p.png b/p.png\nBinary files a/p.png and b/p.png differ'
 ])assert.throws(()=>parseDiff(malformed));
 assert.equal(parseDiff(base+'\n\\ No newline at end of file').length,1);
});
test('exact indentation must match; incorrect line/context/deletion withheld',()=>{
 const files=parseDiff('--- a/x\n+++ b/x\n@@ -1,2 +1,2 @@\n context\n-old\n+  new');
 const common={...bug.report.findings[0],file:'x',line:2};
 const findings=[{...common,evidence:'new'},{...common,line:1,evidence:'context'},{...common,evidence:'old'},{...common,evidence:'  new'}];
 const r=validateReport({summary:'QA',findings},files);
 assert.equal(r.findings.length,1);assert.equal(r.rejected.length,3);assert.equal(r.findings[0].evidence,'  new');
});
test('model should not infer business requirements and keep uncertainties hypothetical',async()=>{
 await review(bug.diff,{apiKey:'test',fetcher:async(url,options)=>{
  const prompt=JSON.parse(options.body).messages[0].content;
  assert.match(prompt,/Do not invent business requirements/);assert.match(prompt,/prefer no finding/);assert.match(prompt,/hypothesis/);
  return good();
 }});
});
