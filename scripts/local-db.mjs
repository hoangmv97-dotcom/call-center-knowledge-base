import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
export function localStore(){
 const db=new DatabaseSync(':memory:'),blobs=new Map();
 for(const f of readdirSync('drizzle').sort())if(f.endsWith('.sql'))db.exec(readFileSync('drizzle/'+f,'utf8'));
 function prepare(sql,args=[]){
  const cmd=db.prepare(sql);
  const execute=()=>({results:cmd.all(...args)});
  return {execute,bind:(...a)=>prepare(sql,a),first:async()=>cmd.get(...args),all:async()=>execute(),run:async()=>({meta:cmd.run(...args)})}
 }
 async function batch(statements){
  db.exec('BEGIN');
  try{
   const results=statements.map(statement=>statement.execute());
   db.exec('COMMIT');
   return results
  }catch(e){db.exec('ROLLBACK');throw e}
 }
 return {DB:{prepare,batch},BUCKET:{put:async(k,v)=>blobs.set(k,v),get:async k=>blobs.has(k)?{body:blobs.get(k)}:null,delete:async keys=>keys.forEach(k=>blobs.delete(k))}};
}
