// 本地无凭证路由校验：node dev/check.mjs
// 保留原 22 项回归意图；身份改为显式注入可信 dev actor，时钟固定在上海 09:00。
import { fixture, memoryDb } from './fixture.mjs';
import { buildSeed, HOUSEHOLDS } from './seed.mjs';
import { businessDate } from '../functions/domain.mjs';

const NOW = new Date('2026-11-17T01:00:00Z'); // 上海 2026-11-17 09:00
const seed = buildSeed(NOW);
const api = fixture({ db: memoryDb(seed), now: () => NOW });
const today = businessDate(NOW);
const asAdmin = { actor: 'admin' };
const asZheng = { actor: 'zheng' };
const asWu = { actor: 'wu' };
const asSun = { actor: 'sun' };
const asFamilyWang = { actor: 'family_wang' };
let failed = 0;

const check = (label, condition, extra) => {
  if (condition) {
    console.log(`  ok   ${label}`);
  } else {
    failed += 1;
    console.log(`  FAIL ${label}`, extra ?? '');
  }
};

const health = await api.request('GET', '/functions/v1/app/api/health');
check('health 200', health.status === 200 && health.body.ok === true);

const board = await api.request(
  'GET',
  `/functions/v1/app/api/board?date=${today}`,
  undefined,
  asAdmin,
);
check('board 200', board.status === 200, board);
check('board total=6', board.body?.total === 6, board.body?.total);
check(
  'board counts 2/1/1/1/1',
  JSON.stringify(board.body?.counts) ===
    JSON.stringify({ green: 2, yellow: 1, orange: 1, red: 1, grey: 1 }),
  board.body?.counts,
);
check('board 暂停户不派发今日结果', board.body?.households.find(h => h.id === HOUSEHOLDS.zhou)?.morning === null);
check('board 王淑珍今晨 normal', board.body?.households.find(h => h.id === HOUSEHOLDS.wang)?.morning === 'normal');
check('open_escalations=2', board.body?.open_escalations === 2, board.body?.open_escalations);
check('board 带 A 角', Boolean(board.body?.households.find(h => h.id === HOUSEHOLDS.wang)?.volunteer_a));

const morning = await api.request(
  'GET',
  `/functions/v1/app/api/tasks?date=${today}&slot=morning`,
  undefined,
  asAdmin,
);
check('今日早班 5 户（排除暂停）', morning.body?.items.length === 5, morning.body?.items.length);
check('早班已打卡 4 条（陈桂英漏巡）', morning.body?.items.filter(i => i.outcome).length === 4, morning.body?.items.filter(i => i.outcome).length);

const evening = await api.request(
  'GET',
  `/functions/v1/app/api/tasks?date=${today}&slot=evening`,
  undefined,
  asAdmin,
);
check('今日晚班全部待打卡', evening.body?.items.every(i => i.outcome === null), evening.body?.items);

const family = await api.request(
  'GET',
  `/functions/v1/app/api/family?household=${HOUSEHOLDS.liu}`,
  undefined,
  asFamilyWang,
);
check('家属视角 200', family.status === 200, family);
check('家属视角 3 条巡查', family.body?.patrols.length === 3, family.body?.patrols.length);
check('家属视角 4 条升级', family.body?.escalations.length === 4, family.body?.escalations.length);
check('家属视角按时间倒序', family.body?.patrols[0]?.patrol_date === today, family.body?.patrols);

const first = await api.request(
  'POST',
  '/functions/v1/app/api/checkin',
  {
    household_id: HOUSEHOLDS.wang,
    date: today,
    slot: 'evening',
    outcome: 'normal',
    note: '样例打卡',
  },
  asZheng,
);
check('晚班打卡写入 200', first.status === 200 && first.body.created === true, first);

const second = await api.request(
  'POST',
  '/functions/v1/app/api/checkin',
  {
    household_id: HOUSEHOLDS.wang,
    date: today,
    slot: 'evening',
    outcome: 'unclear',
    note: '改成看不清',
  },
  asWu,
);
check('重复打卡走更新', second.body.created === false && second.body.patrol.id === first.body.patrol.id, second);

const paused = await api.request(
  'POST',
  '/functions/v1/app/api/checkin',
  {
    household_id: HOUSEHOLDS.zhou,
    date: today,
    slot: 'evening',
    outcome: 'normal',
  },
  asSun,
);
check('暂停户拒绝打卡 409', paused.status === 409, paused);

const badOutcome = await api.request(
  'POST',
  '/functions/v1/app/api/checkin',
  {
    household_id: HOUSEHOLDS.wang,
    date: today,
    slot: 'evening',
    outcome: 'whatever',
  },
  asZheng,
);
check('非法三态拒绝 400', badOutcome.status === 400, badOutcome);

const badSlot = await api.request(
  'GET',
  '/functions/v1/app/api/tasks?slot=noon',
  undefined,
  asAdmin,
);
check('非法时段拒绝 400', badSlot.status === 400, badSlot);

const unknown = await api.request(
  'GET',
  '/functions/v1/app/api/nope',
  undefined,
  asAdmin,
);
check('未知路由 404', unknown.status === 404, unknown);

const after = api.db.dump().patrols.filter(
  row => row.household_id === HOUSEHOLDS.wang && row.patrol_date === today && row.slot === 'evening',
);
check('两次打卡只留一条 patrol 行', after.length === 1 && after[0].outcome === 'unclear', after);

console.log(failed ? `\n${failed} 项未通过` : '\n全部通过');
process.exit(failed ? 1 : 0);
