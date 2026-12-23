export const LIMITS=Object.freeze({diff:60000,files:30,lines:1600,log:12000});
export function parseDiff(text) {
  if(typeof text!=='string'||new TextEncoder().encode(text).length>LIMITS.diff)throw Error('Diff exceeds 60 KB');
  if(!text.trim())return [];
  const files=[];let file=null,hunk=null,newNo=0,oldNo=0,oldLeft=0,newLeft=0,lineCount=0;
  const finish=()=>{if(hunk&&(oldLeft!==0||newLeft!==0))throw Error('Incomplete hunk');hunk=null};
  const clean=p=>{const x=p.replace(/^[ab]\//,'');if(!x||x.includes('..')||x.startsWith('/')||/[\x00-\x1f]/.test(x))throw Error('Invalid path');return x};
  for(const raw of text.replace(/\r\n/g,'\n').split('\n')){
    if(++lineCount>LIMITS.lines)throw Error('Diff exceeds 1,600 lines');
    if(raw.startsWith('diff --git ')){finish();file=null;continue}
    if(hunk && oldLeft===0 && newLeft===0)finish();
    if(!hunk&&raw.startsWith('+++ ')){
      const p=raw.slice(4).split('\t')[0];if(p==='/dev/null'){file={path:null,lines:[]};continue}
      file={path:clean(p),lines:[]};if(files.some(f=>f.path===file.path))throw Error('Repeated file');files.push(file);
      if(files.length>LIMITS.files)throw Error('Too many files');continue;
    }
    const match=raw.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if(match){finish();if(!file)throw Error('Hunk missing file');hunk=true;oldNo=Number(match[1]);oldLeft=Number(match[2]??1);newNo=Number(match[3]);newLeft=Number(match[4]??1);continue}
    if(hunk&&raw[0]&&' +-'.includes(raw[0])){
      const kind=raw[0]; const row={kind,text:raw.slice(1),old:kind==='+'?null:oldNo++,new:kind==='-'?null:newNo++};
      if(kind!=='+')oldLeft--;if(kind!=='-')newLeft--;if(oldLeft<0||newLeft<0)throw Error('Invalid hunk length');
      file.lines.push(row);continue
    }
    if(hunk&&raw!=='\\ No newline at end of file')throw Error('Malformed hunk');
  }
  finish();if(!files.length||!files.some(f=>f.lines.length))throw Error('No supported text hunks');return files;
}
const severities=['critical','high','medium','low'];
export function validateReport(report,files){
  if(!report||typeof report.summary!=='string'||report.summary.length>1000||!Array.isArray(report.findings)||report.findings.length>20)throw Error('Invalid model report');
  const findings=[],rejected=[];
  for(const f of report.findings){
    const row=files.find(x=>x.path===f?.file)?.lines.find(x=>x.new===f.line&&x.kind==='+');
    const valid=row&&Number.isInteger(f.line)&&typeof f.evidence==='string'&&f.evidence.trim().length>0&&row.text.trim()===f.evidence.trim()&&severities.includes(f.severity)&&typeof f.title==='string'&&f.title.length<=150&&typeof f.explanation==='string'&&f.explanation.length<=1000&&typeof f.suggestion==='string'&&f.suggestion.length<=1000&&['hypothesis','confirmed-by-diff'].includes(f.certainty);
    if(!valid){rejected.push({reason:'Finding failed evidence / location / schema validation'});continue}
    if(findings.some(x=>x.file===f.file&&x.line===f.line&&x.title===f.title))continue;
    findings.push({file:f.file,line:f.line,evidence:row.text,severity:f.severity,title:f.title,explanation:f.explanation,suggestion:f.suggestion,certainty:f.certainty,decision:'pending'});
  }
  return {summary:report.summary,findings,rejected};
}
export function checkSecrets(text){return /(?:sk-or-v1-|sk-proj-|ghp_|github_pat_|AKIA)[A-Za-z0-9_-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:api[_-]?key|password|secret|token)\s*[:=]\s*['"][^'"]{8,}['"]/i.test(text)}
export function logStatus(text){if(!text?.trim())return {status:'not-run',source:'No log imported'};if(text.length>LIMITS.log)throw Error('Log exceeds 12,000 characters');return {status:'unverified',source:'User-supplied log (not authenticated)',text};}

// Pure audit helpers: decisions bind to the exact diff and finding citation.
export function decisionKey(diffHash,f){return diffHash?JSON.stringify([diffHash,f.file,f.line,f.title]):null}
export function restoreDecisions(report,diffHash,history){
 if(!diffHash)return;
 for(const finding of report.findings){
  const key=decisionKey(diffHash,finding);
  const item=history.find(h=>h.key===key&&h.diffHash===diffHash&&['confirmed','rejected'].includes(h.decision));
  if(item)finding.decision=item.decision;
 }
}
export function triageSummary(report){
 const findings=report?.findings||[],withheld=report?.rejected?.length||0;
 const confirmed=findings.filter(f=>f.decision==='confirmed').length,rejected=findings.filter(f=>f.decision==='rejected').length;
 return {valid:findings.length,withheld,confirmed,rejected,decided:confirmed+rejected,pending:findings.length-confirmed-rejected};
}
export async function sha256(text){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
 return [...new Uint8Array(bytes)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
