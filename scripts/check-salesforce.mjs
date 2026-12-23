import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import worker from '../dist/server/index.js';
import {localStore} from './local-db.mjs';

const result=await worker.fetch(new Request('https://test.invalid/hotline'),localStore(),{});
const html=await result.text();
assert.equal(result.status,200);
assert.ok(html.includes(readFileSync('modules/salesforce.js','utf8')));
const norm=html.match(/^function norm\(s\).*$/m)[0];
const model=html.match(/^function salesforceModel\(\)\{[\s\S]*?^\}/m)[0];
const {parse,serialize,categories,search}=runInNewContext(norm+'\n'+model+'\nsalesforceModel()');
assert.equal(parse('[]').length,0);
const rows=parse(JSON.stringify(Array.from({length:12},(_,i)=>({
  caseReason:String(i%2),subReason:'S',subReasonDetail:'D',subject:i,kw:i===11?'Đổi điểm':'Đổi điểm '+i,scope:'A'
}))));
assert.equal(categories(rows).length,2);
assert.equal(rows[0].cells.length,5);
assert.deepEqual(Object.keys(JSON.parse(serialize(rows))[0]),['Case Reason','Sub Reason','Sub Reason Detail','Subject','Định nghĩa (KW)']);
assert.equal(parse('[{"Case Reason":"A","kw":"B","Phạm vi":"C"}]')[0].cells.join('|'),'A||||B');
assert.doesNotMatch(html,/recordAction\('Cài đặt Salesforce'/);
assert.match(html,/row\('Cài đặt Salesforce'/);
assert.equal(serialize(parse(serialize(rows))),serialize(rows));
const matches=search(rows,'  DOI  diem  ','');
assert.equal(matches.suggestions.length,8);
assert.equal(matches.selected,rows[11]);
assert.equal(matches.suggestions[0],rows[11]);
assert.equal(search(rows,'đổi','0').matches.length,6);
assert.equal(search(rows,'đổi','').selected,null);
assert.equal(search(rows,'IEM 4','').selected,rows[4]);
assert.equal(search(rows,'IEM 4','1').matches.length,0);
assert.equal(search(rows,'','').suggestions.length,0);
assert.throws(()=>parse('bad'),/JSON/);
assert.throws(()=>parse('{}'),/mảng/);
assert.throws(()=>parse('[{}]'),/Case Reason/);
assert.throws(()=>parse('[{"Case Reason":"a","kw":{}}]'),/Định nghĩa/);
console.log('OK: empty state, import validation, JSON round trip, Vietnamese search, category, exact and single matches, 8 suggestions.');
