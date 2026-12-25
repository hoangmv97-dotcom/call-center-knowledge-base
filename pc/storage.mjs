import { DatabaseSync } from 'node:sqlite';
import {randomUUID} from 'node:crypto';

export class LocalD1 {
  constructor(path) {
    this.db=new DatabaseSync(path,{enableForeignKeyConstraints:true,timeout:5000});
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;');
  }
  prepare(sql){return new LocalStatement(this,sql,[]);}
  async batch(statements){
    if(!Array.isArray(statements)||statements.some(s=>!(s instanceof LocalStatement)||s.owner!==this))throw Error('Invalid batch');
    this.db.exec('BEGIN IMMEDIATE');
    try{const result=statements.map(s=>s.execute());this.db.exec('COMMIT');return result;}
    catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  close(){this.db.close();}
}
class LocalStatement {
  constructor(owner,sql,params){Object.assign(this,{owner,sql,params});}
  bind(...params){return new LocalStatement(this.owner,this.sql,params);}
  execute(){
    const stmt=this.owner.db.prepare(this.sql);
    if(stmt.columns().length)return {success:true,results:stmt.all(...this.params).map(r=>({...r}))};
    const meta=stmt.run(...this.params);
    return {success:true,results:[],meta:{changes:Number(meta.changes),last_row_id:Number(meta.lastInsertRowid)}};
  }
  async all(){return this.execute();}
  async run(){return this.execute();}
  async first(column){const row=this.execute().results[0];return row?(column===undefined?row:row[column]??null):null;}
}

export const objectSchema=`CREATE TABLE pc_objects(
  key TEXT PRIMARY KEY, body BLOB NOT NULL, etag TEXT NOT NULL,
  http_metadata TEXT NOT NULL, custom_metadata TEXT NOT NULL, uploaded TEXT NOT NULL
);`;
const metaCols='key,length(body) AS size,etag,http_metadata,custom_metadata,uploaded';
const info=r=>r?{key:r.key,size:r.size,etag:r.etag,httpMetadata:JSON.parse(r.http_metadata),customMetadata:JSON.parse(r.custom_metadata),uploaded:new Date(r.uploaded)}:null;
const asBytes=async value=>{
  if(typeof value==='string')return Buffer.from(value);
  if(value instanceof ArrayBuffer)return Buffer.from(value);
  if(ArrayBuffer.isView(value))return Buffer.from(value.buffer,value.byteOffset,value.byteLength);
  if(value instanceof ReadableStream||value instanceof Blob)return Buffer.from(await new Response(value).arrayBuffer());
  throw Error('Unsupported object body');
};
export class LocalBucket {
  constructor(path) {
    this.db=new DatabaseSync(path,{timeout:5000});
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;');
  }
  async head(key){return info(this.db.prepare('SELECT '+metaCols+' FROM pc_objects WHERE key=?').get(key));}
  async get(key,options={}){
    const row=this.db.prepare('SELECT '+metaCols+',body FROM pc_objects WHERE key=?').get(key);
    if(!row)return null;
    const range=options.range;
    let body=Buffer.from(row.body);
    if(range){
      const {offset,length}=range;
      if(!Number.isSafeInteger(offset)||!Number.isSafeInteger(length)||offset<0||length<1||offset>=body.length)throw Error('Unsupported range');
      body=body.subarray(offset,offset+length);
    }
    const copy=Uint8Array.from(body);
    return {...info(row),body:new Response(copy).body,arrayBuffer:async()=>copy.buffer,
      text:async()=>new TextDecoder().decode(copy),json:async()=>JSON.parse(new TextDecoder().decode(copy))};
  }
  async put(key,value,options={}){
    // Buffer before acquiring the transaction; conditional check and write must be atomic.
    const bytes=await asBytes(value);
    const http=JSON.stringify(options.httpMetadata||{}), custom=JSON.stringify(options.customMetadata||{});
    const onlyIf=options.onlyIf||{};
    if(Object.keys(onlyIf).some(k=>!['etagMatches','etagDoesNotMatch'].includes(k)))throw Error('Unsupported condition');
    const etag=randomUUID().replaceAll('-',''),uploaded=new Date().toISOString();
    this.db.exec('BEGIN IMMEDIATE');
    try{
      const current=this.db.prepare('SELECT etag FROM pc_objects WHERE key=?').get(key);
      const match=onlyIf.etagMatches,not=onlyIf.etagDoesNotMatch;
      if((match!==undefined&&(!current||(match!=='*'&&match!==current.etag)))||
         (not!==undefined&&current&&(not==='*'||not===current.etag))){
        this.db.exec('ROLLBACK');return null;
      }
      this.db.prepare(`INSERT INTO pc_objects(key,body,etag,http_metadata,custom_metadata,uploaded) VALUES(?,?,?,?,?,?)
        ON CONFLICT(key) DO UPDATE SET body=excluded.body,etag=excluded.etag,http_metadata=excluded.http_metadata,
        custom_metadata=excluded.custom_metadata,uploaded=excluded.uploaded`).run(key,bytes,etag,http,custom,uploaded);
      this.db.exec('COMMIT');
      return {key,size:bytes.length,etag,httpMetadata:JSON.parse(http),customMetadata:JSON.parse(custom),uploaded:new Date(uploaded)};
    }catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  async delete(keys){
    const list=Array.isArray(keys)?keys:[keys];
    this.db.exec('BEGIN IMMEDIATE');
    try{const del=this.db.prepare('DELETE FROM pc_objects WHERE key=?');for(const key of list)del.run(key);this.db.exec('COMMIT');}
    catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  async list({prefix='',cursor,limit=1000}={}){
    const n=Math.max(1,Math.min(1000,Math.trunc(limit)||1000));
    const after=cursor===undefined?null:Buffer.from(cursor,'base64url').toString();
    const rows=this.db.prepare('SELECT '+metaCols+' FROM pc_objects WHERE substr(key,1,length(?))=? AND (? IS NULL OR key>?) ORDER BY key LIMIT ?')
      .all(prefix,prefix,after,after,n+1);
    const truncated=rows.length>n,objects=rows.slice(0,n).map(info);
    return {objects,truncated,cursor:truncated?Buffer.from(objects.at(-1).key).toString('base64url'):undefined};
  }
  close(){this.db.close();}
}
