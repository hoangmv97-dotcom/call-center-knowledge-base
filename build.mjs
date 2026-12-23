import {gzipSync} from 'node:zlib';
import {readdirSync, readFileSync, writeFileSync, mkdirSync, cpSync} from 'node:fs';
import {Script, runInNewContext} from 'node:vm';
const read = name=>readFileSync(new URL(name,import.meta.url),'utf8');
// Serve the PDF.js distribution from our own origin, separately from page HTML.
const pdfAssets={};
for(const name of readdirSync(new URL('vendor/pdfjs/',import.meta.url)).sort()){
 const bytes=readFileSync(new URL('vendor/pdfjs/'+name,import.meta.url));
 pdfAssets[name]=gzipSync(bytes,{level:9}).toString('base64');
}
const model=read('tickets/model.js');
const mailLink=read('tickets/mail-link.js');
const ticketPane=read('tickets/client.js')
  .replace('/*TICKET_MODEL*/',()=>model)
  .replace('/*TICKET_SETTINGS*/',()=>read('tickets/settings.js'))
  .replace('/*MAIL_TOOLS*/',()=>read('tickets/mail-utils.js'))
  .replace('/*MAIL_LINK*/',()=>mailLink)
  .replace('/*LOCAL_STORE*/',()=>read('tickets/local.js'))
  .replace('/*TICKET_HTML*/',()=>JSON.stringify('<style>'+read('tickets/style.css')+'</style>'+read('tickets/view.html')));
// Each section is a separate page. Project shares the schedule renderer.
const lapserModule=read('lapser/client.js').replace('/*SURVEY_LOGIC*/',()=>read('lapser/logic.js'))
  .replace('/*SURVEY_TEMPLATE*/',()=>read('lapser/template.js'));
const hubModules={tickets:ticketPane};
for(const name of ['schedule','shrinkage','quality','report'])hubModules[name]=read('modules/'+name+'.js').replace('/*MAIL_LINK*/',()=>mailLink);
const source=read('index.html').replace('/*SALESFORCE_MODULE*/',()=>read('modules/salesforce.js'));
const spreadsheet=source.match(/<script id="spreadsheet" type="application\/octet-stream">[A-Za-z0-9+/=]+<\/script>/)?.[0];
if(!spreadsheet||!source.includes('/*HUB_MODULE*/'))throw Error('Missing module inserts');
const page = source.replace(spreadsheet,'<!--EXCEL-->').replace('<html lang="vi" data-edition="owner"','<html lang="vi" data-edition="site"');
const types = JSON.parse(page.match(/const attachmentTypes = (\{[\s\S]*?\n\});/)[1]);
const data = JSON.parse(page.match(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/)[1]);
const api = model+'\n'+read('tickets/validate.js')+'\n'+read('tickets/api.js')+'\n'+read('worker.mjs');

const validator=source.match(/^function validateDataset\(data\) \{[\s\S]*?^\}/m)?.[0];
const scheduleTeams=source.match(/^function scheduleTeamsFor\(isProject,configured\)\{[\s\S]*?^\}/m)?.[0];
const formControls=source.match(/^const editableFormControls=\{[\s\S]*?^\};/m)?.[0];
const formLabels=source.match(/^const formLabelsByModule=\{[\s\S]*?^\};/m)?.[0];
const leaveTeams=source.match(/^const defaultLeaveTeams=\[[\s\S]*?^\]\.map[^\n]*;/m)?.[0];
const leaveTypes=source.match(/^const defaultLeaveTypes=\[[\s\S]*?^\]\.map[^\n]*;/m)?.[0];
const leaveDays=source.match(/^function countLeaveDays\(start,end\)\{[\s\S]*?^\}/m)?.[0];
const effectRules=[
  /^const christmasEffects=\[[\s\S]*?^\];/m,
  /^const initial(?:Christmas|TextEffect)=.*;/gm,
  /^const textEffectModes=.*;/m,
  /^function validHexColor\(color\)\{.*\}/m
].flatMap(pattern=>source.match(pattern)||[]);
if(effectRules.length!==5)throw new Error('Missing shared appearance effect rules');
if(!leaveTeams||!leaveTypes||!leaveDays)throw new Error('Missing shared leave form rules');
if(!formLabels||!formControls||!scheduleTeams)throw new Error('Missing shared form field labels');
if(!validator)throw new Error('Missing shared dataset validator');
const app = source.match(/<script id="app">([\s\S]*?)<\/script>/)?.[1];
if (!app || !page.includes('<html lang="vi" data-edition="site"')) throw new Error('Missing application or site edition marker');
new Script(app.replace('/*LAPSER_MODULE*/',()=>lapserModule),{filename:'lapser.html'});
for(const [name,script] of Object.entries(hubModules))new Script(app.replace('/*HUB_MODULE*/',()=>script),{filename:name+'.html'});
runInNewContext('('+validator+')(seed)', {seed:structuredClone(data)});
mkdirSync(new URL('dist/server/',import.meta.url),{recursive:true});
writeFileSync(new URL('dist/server/index.js',import.meta.url),
  'const pdfAssets='+JSON.stringify(pdfAssets)+';\n'+
  'const lapserModule='+JSON.stringify(lapserModule)+';\n'+
  'const hubModules='+JSON.stringify(hubModules)+';\nconst spreadsheet='+JSON.stringify(spreadsheet)+';\n'+
  'const page='+JSON.stringify(page)+';\nconst types='+JSON.stringify(types)+';\nconst seed='+JSON.stringify(data)+';\n'+
  validator+'\n'+formLabels+'\n'+formControls+'\n'+scheduleTeams+'\n'+leaveTypes+'\n'+leaveTeams+'\n'+leaveDays+'\n'+effectRules.join('\n')+'\n'+api);

cpSync(new URL('drizzle/',import.meta.url),new URL('dist/drizzle/',import.meta.url),{recursive:true});

// Shared build inputs for the isolated static preview.
export {page, spreadsheet, hubModules, lapserModule};
