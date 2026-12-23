import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import fs from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
const runner=process.env.PLAYWRIGHT_MODULE;
const {chromium}=runner?await import(pathToFileURL(runner)):await import('playwright');
const root=fileURLToPath(new URL('../docs/',import.meta.url));
const types={'.html':'text/html','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml'};
const prefix='/osk-ai-code-reviewer/';
const server=createServer(async(req,res)=>{
  try{const u=new URL(req.url,'http://localhost');if(!u.pathname.startsWith(prefix)){res.writeHead(404);res.end();return}
    const name=u.pathname.slice(prefix.length)||'index.html';const file=path.join(root,name);
    if(!file.startsWith(root)){res.writeHead(403);res.end();return}
    res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});res.end(await fs.readFile(file));
  }catch{res.end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
 browser=await chromium.launch({headless:true});
 const base=process.env.PUBLIC_URL||('http://127.0.0.1:'+server.address().port+prefix);
 for(const width of [320,360,375,390,430,1440]){
   const page=await browser.newPage({viewport:{width,height:width===1440?1000:844},deviceScaleFactor:1});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base);await page.locator('#title').waitFor();
   assert.match(await page.locator('#notice').textContent(),/отчёты по примерам подготовлены заранее.*OpenRouter доступно в локальной версии/);
   assert.equal(await page.locator('#mode').textContent(),'Интерактивная проверка');
   assert(!/(демо|demo)/i.test(await page.locator('body').innerText()));
   await page.locator('#run').focus();await page.keyboard.press('Enter');await page.locator('.finding').waitFor();
   assert.equal(await page.locator('#evidenceGate').textContent(),'1 / 1');
   await page.locator('#jumpReport').click();assert(await page.locator('#report').evaluate(e=>e===document.activeElement));
   assert.equal(await page.locator('link[rel=icon]').getAttribute('href'),'icon.svg');
   assert.equal(await page.locator('#triageGate').textContent(),'0 / 1');
   await page.locator('.citation button').first().focus();await page.keyboard.press('Enter');
   assert.equal(await page.locator('.row.target').count(),1);
   assert(await page.locator('.row.target').evaluate(e=>e===document.activeElement));
   await page.locator('#toggleLog').click();assert.equal(await page.locator('#toggleLog').getAttribute('aria-expanded'),'true');
   await page.locator('.decision-controls button').first().click();
   await page.locator('#history .history').waitFor();
   assert.equal(await page.locator('#triageGate').textContent(),'1 / 1');
   await page.locator('#findingFilter').selectOption('pending');assert.equal(await page.locator('.finding').count(),0);
   await page.locator('#findingFilter').selectOption('confirmed');assert.equal(await page.locator('.finding').count(),1);
   await page.locator('#findingFilter').selectOption('all');
   const downloadPromise=page.waitForEvent('download');await page.locator('#export').click();const download=await downloadPromise;
   const data=JSON.parse(await fs.readFile(await download.path(),'utf8'));assert.match(data.diffSha256,/^[a-f0-9]{64}$/);assert.equal(data.findings[0].decision,'confirmed');assert.equal(data.decisions.length,1);
   await page.locator('#testLog').filter({hasText:'Хеш лога проверен'}).waitFor();
   assert.equal(await page.locator('#testState').textContent(),'ПРОВАЛЕН');
   await page.locator('#logFile').setInputFiles({name:'external.log',mimeType:'text/plain',buffer:Buffer.from('External test output: PASS')});
   await page.locator('#testLog').filter({hasText:'подлинность не подтверждена'}).waitFor();
   assert.equal(await page.locator('#testState').textContent(),'НЕ ПРОВЕРЕН');
   await page.locator('[data-id="bug"]').click();
   await page.locator('#run').click();
   await page.locator('#testLog').filter({hasText:'Хеш лога проверен'}).waitFor();
   const metrics=await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth,body:document.body.scrollWidth,diff:document.querySelector('.code').clientWidth,diffScroll:document.querySelector('.code').scrollWidth,oversized:[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1&& !e.closest('.code')).map(e=>e.tagName+'.'+e.className).slice(0,12)}));
   console.log(width,JSON.stringify(metrics));
   assert(metrics.document<=width+1&&metrics.body<=width+1,'Page overflow at '+width);
   assert.equal(metrics.oversized.length,0);
   await page.locator('details summary').click();
   assert(await page.locator('#import').isDisabled());
   await page.locator('details summary').click();
   assert.equal(errors.length,0);
   await page.reload();await page.locator('#history .history').waitFor();await page.locator('#run').click();await page.locator('.finding').waitFor();assert.equal(await page.locator('.decision-controls button').first().isDisabled(),true);
   assert.equal(await page.locator('#triageGate').textContent(),'1 / 1');
   for(const id of ['clean','ambiguous','injection','empty']){await page.locator('[data-id="'+id+'"]').click();await page.locator('#run').click();await page.locator('#findings .empty').waitFor();}
   await page.locator('[data-id="bug"]').click();await page.locator('#run').click();await page.locator('.decision-controls button').last().click();await page.locator('#history .history').first().waitFor();
   assert.equal(await page.locator('#history .history').count(),2);
   if(process.env.SCREENSHOTS==='1'&&[390,1440].includes(width)){await page.locator('#clearHistory').click();await page.locator('[data-id="bug"]').click();await page.locator('#run').click();await page.screenshot({path:path.join(root,'screenshots',width===390?'review-mobile.png':'code-review.png'),fullPage:true});if(width===390){await page.locator('#review').evaluate(e=>e.scrollIntoView({block:'start'}));await page.screenshot({path:path.join(root,'screenshots','review-mobile-viewport.png'),fullPage:false});await page.locator('#report').evaluate(e=>e.scrollIntoView({block:'start'}));await page.screenshot({path:path.join(root,'screenshots','review-mobile-finding.png'),fullPage:false});}else{await page.evaluate(()=>scrollTo(0,0));await page.locator('#review').evaluate(e=>e.scrollIntoView({block:'start'}));await page.screenshot({path:path.join(root,'screenshots','review-desktop-viewport.png'),fullPage:false});}}
   if(width===1440){
     await page.locator('details summary').click();
     const composite='diff --git a/new.js b/new.js\nnew file mode 100644\n--- /dev/null\n+++ b/new.js\n@@ -0,0 +1 @@\n+newCall()\ndiff --git a/old.js b/old.js\ndeleted file mode 100644\n--- a/old.js\n+++ /dev/null\n@@ -1 +0,0 @@\n-oldCall()';
     await page.locator('#custom').fill(composite);await page.locator('#load').click();
     assert.equal(await page.locator('.file').count(),2);assert.equal(await page.locator('.row.plus').count(),1);assert.equal(await page.locator('.row.minus').count(),1);
     await page.locator('#custom').fill('--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n+unexpected');await page.locator('#load').click();
     await page.locator('#error').filter({hasText:'Unexpected line'}).waitFor();
     assert.equal(await page.locator('#diffGate').textContent(),'Ошибка');
   }
   await page.close();
 }
 // Simulated API test only; verify a late response cannot overwrite a newly selected diff.
 if(!process.env.PUBLIC_URL){
   const page=await browser.newPage({viewport:{width:1440,height:1000}});
   await page.route('**/api/status',r=>r.fulfill({json:{local:true,live:true}}));
   let release,requestStarted;
   const pending=new Promise(r=>release=r),arrived=new Promise(r=>requestStarted=r);
   await page.route('**/api/review',async route=>{
     requestStarted();await pending;
     await route.fulfill({json:{summary:'Late report',findings:[],rejected:[],model:'mock:free',source:'OpenRouter live'}});
   });
   await page.goto(base);await page.locator('#mode').filter({hasText:'Live'}).waitFor();
   await page.locator('#consent').check();await page.locator('#run').click();await arrived;
   await page.locator('[data-id="clean"]').click();release();
   await page.waitForFunction(()=>!document.getElementById('run').disabled);
   assert.equal(await page.locator('#title').textContent(),'Обозначение валюты');
   assert.equal(await page.locator('#summary').textContent(),'Запустите проверку, чтобы увидеть отчёт.');
   assert.equal(await page.locator('#status').textContent(),'В очереди');
   await page.unroute('**/api/review');
   await page.route('**/api/review',r=>r.fulfill({status:429,json:{error:'Free model rate limited (429). Retry later.'}}));
   await page.locator('#consent').check();await page.locator('#run').click();await page.locator('#error').filter({hasText:'429'}).waitFor();
   assert.equal(await page.locator('#status').textContent(),'Ошибка');assert.equal(await page.locator('#model').textContent(),'');
   assert(await page.locator('#export').isDisabled());await page.close();
 }
}finally{await browser?.close();server.close()}
