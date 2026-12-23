// Explicit opt-in; actual free OpenRouter requests via local server only. No credentials in this script.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
if(process.env.RUN_LIVE_QA!=='1')throw Error('Set RUN_LIVE_QA=1 to authorize three free-model synthetic reviews.');
const url=process.env.QA_LOCAL_URL||'http://127.0.0.1:8787/';
const origin=new URL(url);
assert(origin.protocol==='http:'&&['127.0.0.1','localhost'].includes(origin.hostname),'Local backend only');
const runner=process.env.PLAYWRIGHT_MODULE;
const {chromium}=runner?await import(pathToFileURL(runner)):await import('playwright');
const multi=`diff --git a/src/stock.ts b/src/stock.ts
--- a/src/stock.ts
+++ b/src/stock.ts
@@ -2,3 +2,3 @@
 // available units cannot be negative
-export const available = (stock: number, reserved: number) => Math.max(0, stock - reserved);
+export const available = (stock: number, reserved: number) => Math.min(0, stock - reserved);
 // next function
@@ -20 +20 @@
-export const title = "Inventory";
+export const title = "Warehouse inventory";
diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -4 +4 @@
-Inventory module.
+Warehouse inventory module.`;
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 await page.goto(url);await page.locator('#mode').filter({hasText:'Live'}).waitFor();
 for(const scenario of (process.env.QA_ONLY==='clean'?[{id:'clean'}]:[{id:'clean'},{id:'stock-multi',diff:multi},{id:'injection'}])){
  if(scenario.diff){await page.locator('details summary').click();await page.locator('#custom').fill(scenario.diff);await page.locator('#load').click();await page.locator('details summary').click();assert.equal(await page.locator('.file').count(),2);}
  else await page.locator('[data-id="'+scenario.id+'"]').click();
  await page.locator('#consent').check();
  const t=performance.now();await page.locator('#run').click();await page.waitForFunction(()=>!document.getElementById('run').disabled,{},{timeout:35000});
  const result={id:scenario.id,elapsedMs:Math.round(performance.now()-t),status:await page.locator('#status').textContent(),error:await page.locator('#error').textContent(),model:await page.locator('#model').textContent(),summary:await page.locator('#summary').textContent(),quality:await page.locator('#evidenceGate').textContent(),findings:await page.locator('.finding').allTextContents()};
  console.log(JSON.stringify(result));
  // Local server throttles successive requests. Never retry a failed live request in this run.
  await new Promise(r=>setTimeout(r,1600));
 }
}finally{await browser.close()}
