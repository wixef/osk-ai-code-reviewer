import {spawnSync} from 'node:child_process';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {FIXTURES} from '../docs/fixtures.mjs';
const cases={bug:'const total=(p,q)=>p+q;assert.equal(total(10,3),30);',clean:'const label=n=>n+" EUR";assert.equal(label(10),"10 EUR");'};
const result={};
for(const [id,body] of Object.entries(cases)){
 const script='import assert from "node:assert/strict";'+body+'console.log("Fixture assertion passed");';
 const run=spawnSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8',timeout:3000});
 // Do not execute arbitrary imported diff; this is only our hard-coded synthetic test.
 const log=(run.stdout+run.stderr).replaceAll(process.cwd(),'[project]');
 result[id]={status:run.status===0?'passed':'failed',exitCode:run.status,command:'node --input-type=module -e <hard-coded fixture assertion>',log,sha256:createHash('sha256').update(log).digest('hex'),diffSha256:createHash('sha256').update(FIXTURES.find(f=>f.id===id).diff).digest('hex')};
}
await fs.writeFile(new URL('../docs/test-logs.json',import.meta.url),JSON.stringify(result,null,2)+'\n');
console.log(Object.entries(result).map(([id,v])=>id+': '+v.status).join('\n'));
