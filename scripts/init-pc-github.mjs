// Restore only the knowledge-base seed contained in the checked-out GitHub source.
// Does NOT recover prior hosted tickets, settings, schedules, reports or attachments.
import {mkdirSync,existsSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {randomUUID} from 'node:crypto';
import {LocalD1,LocalBucket,objectSchema} from '../pc/storage.mjs';
import app from '../dist/server/index.js';

const [target,flag]=process.argv.slice(2);
if(!target||flag!=='--accept-github-baseline'||process.argv.length!==4){
  console.error('Usage: node scripts/init-pc-github.mjs <new-data-directory> --accept-github-baseline');
  console.error('The GitHub seed is not a backup of previously hosted records.');
  process.exit(2);
}
const dir=resolve(target);
if(existsSync(dir))throw Error('Refusing to write to an existing directory.');
if(!existsSync(dirname(dir)))throw Error('Parent directory must already exist.');
mkdirSync(dir,{recursive:false,mode:0o700});
let DB,BUCKET;
try{
  DB=new LocalD1(join(dir,'tickets.sqlite'));
  BUCKET=new LocalBucket(join(dir,'objects.sqlite'));
  for(const f of readdirSync(new URL('../drizzle/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort()){
    DB.db.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));
  }
  BUCKET.db.exec(objectSchema);
  // Ask the built app for the exact seed, including validation/normalization.
  const response=await app.fetch(new Request('https://github-baseline.invalid/api/data'),{DB,BUCKET},{});
  if(!response.ok)throw Error('Cannot read validated source seed.');
  const {data,revision}=await response.json();
  if(revision!=='0'||!Array.isArray(data?.items)||!data.tabs||!data.items.length)throw Error('Unexpected source seed.');
  const root='hotline-shared/v1/documents/';
  const current=randomUUID();
  await BUCKET.put(root+current,JSON.stringify(data),{onlyIf:{etagDoesNotMatch:'*'}});
  const head=await BUCKET.put(root+'head',JSON.stringify({current,previous:null}),{onlyIf:{etagDoesNotMatch:'*'}});
  if(!head)throw Error('Cannot publish initial local snapshot.');
  const reopened=await app.fetch(new Request('https://github-baseline.invalid/api/data'),{DB,BUCKET},{});
  const stored=await reopened.json();
  if(!reopened.ok||stored.revision!==current||JSON.stringify(stored.data)!==JSON.stringify(data))throw Error('Baseline read-back failed.');
  const counts={};
  for(const item of data.items)counts[item.tab]=(counts[item.tab]||0)+1;
  const manifest={
    source:'GitHub embedded knowledge-base seed',
    createdAt:new Date().toISOString(),
    recoveryComplete:false,
    knowledgeBaseRecords:data.items.length,
    moduleCounts:counts,
    ticketRecords:0,
    historicalData:'Not recovered: hosted tickets, project/schedule, QA, registrations, settings, historical revisions and remote attachment bytes.',
    productionReady:false
  };
  writeFileSync(join(dir,'baseline-manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600});
  console.log(JSON.stringify(manifest,null,2));
  console.log('GitHub baseline created. Historical hosted data NOT recovered. Do not switch production without explicit acceptance.');
}finally{
  if(DB)DB.close();
  if(BUCKET)BUCKET.close();
}
