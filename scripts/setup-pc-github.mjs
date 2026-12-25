// Run on the user's own PC. No network writes, no credential output or overwrites.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, relative, isAbsolute, sep } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { randomBytes, pbkdf2Sync } from 'node:crypto';
import { emitKeypressEvents } from 'node:readline';
import { spawnSync } from 'node:child_process';
const repo=fileURLToPath(new URL('../',import.meta.url));
const [flag,target,...extra]=process.argv.slice(2);
if(flag!=='--accept-github-baseline'||extra.length)throw Error('Usage: node scripts/setup-pc-github.mjs --accept-github-baseline [new-private-directory]');
if(Number(process.versions.node.split('.')[0])<24)throw Error('Node.js 24+ required.');
if(!process.stdin.isTTY||!process.stdout.isTTY)throw Error('Use an interactive local terminal to set Owner password.');
const root=resolve(target||join(process.env.LOCALAPPDATA||homedir(),'CallCenterKnowledgeBase'));
const rel=relative(repo,root);
if(!rel||(!rel.startsWith('..'+sep)&&rel!=='..'&&!isAbsolute(rel)))throw Error('Data directory must be outside the source repository.');
if(existsSync(root)||!existsSync(dirname(root)))throw Error('Choose a new private directory with an existing parent. Will not overwrite.');
function hidden(prompt){
  return new Promise((yes,no)=>{
    let value='';const input=process.stdin;
    process.stdout.write(prompt);emitKeypressEvents(input);input.setRawMode(true);input.resume();
    function done(error){input.removeListener('keypress',key);input.setRawMode(false);input.pause();process.stdout.write('\n');error?no(error):yes(value);}
    function key(str,k={}){
      if(k.ctrl&&k.name==='c')return done(Error('Cancelled'));
      if(k.name==='return'||k.name==='enter')return done();
      if(k.name==='backspace'){value=Array.from(value).slice(0,-1).join('');return;}
      if(!k.ctrl&&!k.meta&&str&&!/[\x00-\x1f\x7f]/.test(str)&&value.length+str.length<=128)value+=str;
    }
    input.on('keypress',key);
  });
}
function run(...args){const r=spawnSync(process.execPath,args,{cwd:repo,stdio:'inherit'});if(r.status!==0)throw Error('Setup step failed: '+args[0]);}
console.log('Fresh GitHub baseline only. Prior hosted data and passwords are not recovered.');
console.log('Use an encrypted, private, non-synced directory: '+root);
const password=await hidden('New Owner password (12-128 characters, hidden): ');
if(password.trim().length<12||password.length>128)throw Error('Choose a strong password with at least 12 characters.');
if(await hidden('Confirm Owner password: ')!==password)throw Error('Passwords do not match.');
const salt=randomBytes(16).toString('hex');
const verifier=salt+'.'+pbkdf2Sync(password,salt,100000,32,'sha256').toString('hex');
run('build.mjs');
mkdirSync(root,{mode:0o700});
const data=join(root,'data');
run('scripts/init-pc-github.mjs',data,'--accept-github-baseline');
// Quoted paths are parsed by Node dotenv (Windows backslashes stay literal).
if(/[\r\n"]/.test(data))throw Error('Unsupported path characters.');
const config=[
  'HOTLINE_DATA_DIR="'+data+'"',
  'HOTLINE_GATEWAY_SECRET='+randomBytes(32).toString('hex'),
  'HOTLINE_SESSION_SECRET='+randomBytes(32).toString('hex'),
  'HOTLINE_ADMIN_BOOTSTRAP='+verifier,
  'HOTLINE_BACKEND_ORIGIN=https://pc-not-configured.invalid',
  'HOTLINE_DATA_READY=0',
  'HOTLINE_PC_PORT=8787', ''
].join('\n');
writeFileSync(join(root,'.env.pc'),config,{flag:'wx',mode:0o600});
console.log('Created private SQLite databases and .env.pc in '+root);
console.log('No secrets printed, no network connection configured, production disabled. Keep directory private; do not upload or sync.');
console.log('See docs/pc-hosting.md before enabling the service.');
