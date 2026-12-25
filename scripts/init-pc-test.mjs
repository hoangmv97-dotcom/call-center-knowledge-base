// Creates isolated synthetic test storage only. NEVER use an existing path or production data.
import {mkdirSync,existsSync,readFileSync,readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {LocalD1,LocalBucket,objectSchema} from '../pc/storage.mjs';
const dir=resolve(process.argv[2]||'.pc-test-data');
if(existsSync(dir))throw Error('Refusing to modify existing directory');
mkdirSync(dir,{recursive:true});
const DB=new LocalD1(join(dir,'tickets.sqlite')),BUCKET=new LocalBucket(join(dir,'objects.sqlite'));
for(const file of readdirSync(new URL('../drizzle/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort()){
 DB.db.exec(readFileSync(new URL('../drizzle/'+file,import.meta.url),'utf8'));
}
BUCKET.db.exec(objectSchema);DB.close();BUCKET.close();
console.log('Created empty TEST storage only. Do not connect to live Vercel.');
