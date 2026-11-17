// 仅内存审核证据；不访问服务、数据库或凭据。
import assert from 'node:assert/strict';
import { fixture, memoryDb } from './dev/fixture.mjs';
import { buildSeed, HOUSEHOLDS } from './dev/seed.mjs';
let checks = 0;
function ok(label, condition, detail) { assert.ok(condition, label); checks++; console.log(JSON.stringify({label, detail})); }
const make = (seed = buildSeed()) => fixture({db: memoryDb(seed)});
const date = new Date().toISOString().slice(0,10);
const input = {household_id: HOUSEHOLDS.chen, date, slot:'evening', outcome:'unclear'};
const api = make();
const before = api.db.dump().escalations.length;
const write = await api.request('POST','/functions/v1/app/api/checkin',input);
const board = await api.request('GET',`/functions/v1/app/api/board?date=${date}`);
const h = board.body.households.find(x=>x.id===input.household_id);
ok('打卡成功但五态不变',write.status===200 && h.evening==='unclear' && h.state==='yellow',h);
await api.request('POST','/functions/v1/app/api/checkin',{...input,outcome:'unmet'});
ok('未达成不新增升级',api.db.dump().escalations.length===before,{before,after:api.db.dump().escalations.length});
const bad = await api.request('POST','/functions/v1/app/api/checkin',{...input,date:'2026-02-30'});
ok('不存在日期写入成功',bad.status===200 && api.db.dump().patrols.some(x=>x.patrol_date==='2026-02-30'),bad);
const race = make();
const results = await Promise.all([race.request('POST','/functions/v1/app/api/checkin',input),race.request('POST','/functions/v1/app/api/checkin',input)]);
const dup = race.db.dump().patrols.filter(x=>x.household_id===input.household_id && x.patrol_date===date && x.slot==='evening');
ok('并发首次打卡生成两行',results.every(x=>x.status===200)&&dup.length===2,{created:results.map(x=>x.body.created),rows:dup.length});
const seed = buildSeed();
const template = seed.patrols[0];
seed.patrols = Array.from({length:1000},(_,i)=>({...template,id:`history-${i}`,patrol_date:'2020-01-01'})).concat([{...template,id:'latest',patrol_date:date,slot:'evening'}]);
const capped = make(seed);
const tasks = await capped.request('GET',`/functions/v1/app/api/tasks?date=${date}&slot=evening`);
ok('第1001行今日记录被丢弃',tasks.body.items.find(x=>x.household_id===HOUSEHOLDS.wang).outcome===null,{stored:seed.patrols.length,outcome:tasks.body.items.find(x=>x.household_id===HOUSEHOLDS.wang).outcome});
const NativeDate = globalThis.Date;
try {
  globalThis.Date = class extends NativeDate { constructor(...args) { super(...(args.length?args:['2026-11-17T17:00:00Z'])); } };
  const boundary = await make().request('GET','/functions/v1/app/api/tasks');
  ok('上海次日凌晨仍使用UTC前日',boundary.body.date==='2026-11-17',{instant:'2026-11-18 01:00 Asia/Shanghai',apiDate:boundary.body.date});
} finally { globalThis.Date = NativeDate; }
const anonymous = await make().request('GET',`/functions/v1/app/api/family?household=${HOUSEHOLDS.liu}`);
ok('业务路由无身份也返回家属数据（不代表平台可绕过）',anonymous.status===200,{status:anonymous.status});
console.log(`审核复现断言 ${checks} 项全部通过（断言确认问题存在）`);
