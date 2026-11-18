// Codex independent regression: a new report after human closure must be visible.
import assert from 'node:assert/strict';
import {fixture, memoryDb} from './fixture.mjs';
import {buildSeed, HOUSEHOLDS} from './seed.mjs';
const now = new Date('2026-11-17T01:00:00Z');
const app=fixture({db:memoryDb(buildSeed(now)),now:()=>now});
const body={household_id:HOUSEHOLDS.wang,date:'2026-11-17',slot:'evening',outcome:'unmet'};
const first=await app.request('POST','/functions/v1/app/api/checkin',body,{actor:'zheng'});
assert.equal(first.status,200);
for(const event of first.body.events){
 const done=await app.request('POST',`/functions/v1/app/api/escalations/${event.id}/resolve`,{resolution:'done',note:'verified closed'},{actor:'admin'});
 assert.equal(done.status,200);
}
const again=await app.request('POST','/functions/v1/app/api/checkin',body,{actor:'zheng'});
console.log(JSON.stringify({status:again.status,state:again.body.state,eventStates:again.body.events?.map(e=>e.state)}));
assert.equal(again.body.state,'red','A fresh unmet report after closure must reopen or create a tracked risk, not remain green');
console.log('Independent recurrence regression PASS');