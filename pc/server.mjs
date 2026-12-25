import {existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {LocalD1,LocalBucket} from './storage.mjs';
import {makeHttpServer} from './http.mjs';
import {protectWorker} from './gateway-guard.mjs';
import app from '../dist/server/index.js';
const e=process.env;
if(e.HOTLINE_DATA_READY!=='1')throw Error('Data not verified. Refusing to start. See docs/pc-hosting.md.');
for(const name of ['HOTLINE_DATA_DIR','HOTLINE_GATEWAY_SECRET','HOTLINE_SESSION_SECRET','HOTLINE_BACKEND_ORIGIN'])
  if(!e[name])throw Error('Missing configuration: '+name);
if(e.HOTLINE_GATEWAY_SECRET.length<32||e.HOTLINE_SESSION_SECRET.length<32)throw Error('Secret configuration invalid');
const directory=resolve(e.HOTLINE_DATA_DIR),tickets=join(directory,'tickets.sqlite'),objects=join(directory,'objects.sqlite');
if(!existsSync(tickets)||!existsSync(objects))throw Error('Existing data files required; will not create empty production storage.');
const DB=new LocalD1(tickets),BUCKET=new LocalBucket(objects);
for(const [db,tables] of [[DB.db,['ticket_records','ticket_numbers']],[BUCKET.db,['pc_objects']]])for(const table of tables)
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table))throw Error('Missing required storage schema');
const env={DB,BUCKET,HOTLINE_DATA_READY:e.HOTLINE_DATA_READY,HOTLINE_GATEWAY_SECRET:e.HOTLINE_GATEWAY_SECRET,
 HOTLINE_SESSION_SECRET:e.HOTLINE_SESSION_SECRET,HOTLINE_ADMIN_BOOTSTRAP:e.HOTLINE_ADMIN_BOOTSTRAP};
const server=makeHttpServer(protectWorker(app),env,e.HOTLINE_BACKEND_ORIGIN);
const port=Number(e.HOTLINE_PC_PORT||8787);
if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid port');
server.listen(port,'127.0.0.1',()=>console.log('Hotline PC backend listening on loopback port '+port));
let stopping=false;function stop(){if(stopping)return;stopping=true;server.close(()=>{DB.close();BUCKET.close();});}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
