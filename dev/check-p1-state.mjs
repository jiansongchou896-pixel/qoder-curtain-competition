// P1-1：五态、异常人工处置、通知边界、暂停与跨日。
import { pathToFileURL } from 'node:url';
import { fixture, memoryDb } from './fixture.mjs';
import { buildSeed, HOUSEHOLDS } from './seed.mjs';
import { createSuite } from './test-kit.mjs';

const NOW = new Date('2026-11-17T01:00:00Z'); // 上海 2026-11-17 09:00
const TODAY = '2026-11-17';
const YESTERDAY = '2026-11-16';

export async function run() {
  const suite = createSuite('P1-1 state / handling / notification boundary');
  const { ok } = suite;
  const make = (seed = buildSeed(NOW)) =>
    fixture({ db: memoryDb(seed), now: () => NOW });
  const api = make();
  const boardFor = async date =>
    (await api.request('GET', `/functions/v1/app/api/board?date=${date}`, undefined, { actor: 'admin' })).body;
  const boardHousehold = async (id, date = TODAY) =>
    (await boardFor(date)).households.find(household => household.id === id);
  const resolve = async (id, resolution, note = '') =>
    api.request(
      'POST',
      `/functions/v1/app/api/escalations/${id}/resolve`,
      { resolution, note },
      { actor: 'admin' },
    );

  const base = await boardFor(TODAY);
  ok('基线五态 2/1/1/1/1', JSON.stringify(base.counts) === JSON.stringify({ green: 2, yellow: 1, orange: 1, red: 1, grey: 1 }), base.counts);
  ok('基线 open 待办 2', base.open_escalations === 2, base.open_escalations);

  const before = api.db.dump().escalations.length;
  const unclear = await api.request('POST', '/functions/v1/app/api/checkin', {
    household_id: HOUSEHOLDS.chen, date: TODAY, slot: 'evening', outcome: 'unclear',
  }, { actor: 'sun' });
  ok('陈户晚班看不清写入', unclear.status === 200 && unclear.body.state === 'orange', unclear.body);
  ok('看不清只生成人工复核一条', unclear.body.events.length === 1 && unclear.body.events[0].action === 'manual_review', unclear.body.events);
  ok('看不清不生成家庭通知', !unclear.body.events.some(item => item.action === 'family_notice'));
  ok('看不清不自动报警为红', (await boardHousehold(HOUSEHOLDS.chen)).state === 'orange');
  const reviewId = unclear.body.events[0].id;

  const repeat = await api.request('POST', '/functions/v1/app/api/checkin', {
    household_id: HOUSEHOLDS.chen, date: TODAY, slot: 'evening', outcome: 'unclear',
  }, { actor: 'he' });
  ok('重复看不清不重复待办', api.db.dump().escalations.length === before + 1 && repeat.body.events.length === 1, {
    before, after: api.db.dump().escalations.length,
  });

  const unmet = await api.request('POST', '/functions/v1/app/api/checkin', {
    household_id: HOUSEHOLDS.chen, date: TODAY, slot: 'evening', outcome: 'unmet',
  }, { actor: 'sun' });
  const followup = unmet.body.events.find(item => item.action === 'manual_followup');
  const notice = unmet.body.events.find(item => item.action === 'family_notice');
  ok('未达成进入红色', unmet.body.state === 'red' && (await boardHousehold(HOUSEHOLDS.chen)).state === 'red', unmet.body);
  ok('未达成生成人工跟进与待通知', Boolean(followup && notice), unmet.body.events);
  ok('待通知明确未发送', notice?.notification_status === 'not_sent', notice);
  ok('待办统计包含新事件', (await boardFor(TODAY)).open_escalations === 5);

  const normalAfter = await api.request('POST', '/functions/v1/app/api/checkin', {
    household_id: HOUSEHOLDS.chen, date: TODAY, slot: 'evening', outcome: 'normal',
  }, { actor: 'sun' });
  ok('normal 不覆盖未处理风险', normalAfter.body.state === 'red' && (await boardHousehold(HOUSEHOLDS.chen)).state === 'red', normalAfter.body);

  ok('管理员完成人工跟进', (await resolve(followup.id, 'done', '已电话确认')).status === 200);
  ok('完成跟进后仍有待复核/待通知为橙', (await boardHousehold(HOUSEHOLDS.chen)).state === 'orange');
  ok('人工复核完成', (await resolve(reviewId, 'done', '复看确认安全')).status === 200);
  const noticeDone = await resolve(notice.id, 'done', '已人工电话通知');
  ok('人工通知完成标记送达未核验', noticeDone.body.notification_status === 'manual_unverified', noticeDone.body);
  ok('全部人工完成后漏巡黄', (await boardHousehold(HOUSEHOLDS.chen)).state === 'yellow', await boardHousehold(HOUSEHOLDS.chen));
  const morning = await api.request('POST', '/functions/v1/app/api/checkin', {
    household_id: HOUSEHOLDS.chen, date: TODAY, slot: 'morning', outcome: 'normal',
  }, { actor: 'he' });
  ok('补巡正常后转绿', morning.body.state === 'green', morning.body);

  const wangUnmet = await api.request('POST', '/functions/v1/app/api/checkin', {
    household_id: HOUSEHOLDS.wang, date: TODAY, slot: 'evening', outcome: 'unmet',
  }, { actor: 'zheng' });
  const wangFollow = wangUnmet.body.events.find(item => item.action === 'manual_followup');
  ok('王户未达成红色', wangUnmet.body.state === 'red');
  const failed = await resolve(wangFollow.id, 'failed', '仍未联系上');
  ok('标记失败后保持红色', failed.status === 200 && (await boardHousehold(HOUSEHOLDS.wang)).state === 'red', failed.body);
  ok('重复标记失败 409', (await resolve(wangFollow.id, 'failed')).status === 409);
  const wangNormal = await api.request('POST', '/functions/v1/app/api/checkin', {
    household_id: HOUSEHOLDS.wang, date: TODAY, slot: 'evening', outcome: 'normal',
  }, { actor: 'wu' });
  ok('失败处置不被 normal 清除', wangNormal.body.state === 'red', wangNormal.body);

  const board = await boardFor(TODAY);
  const todos = await api.request('GET', '/functions/v1/app/api/todos', undefined, { actor: 'admin' });
  ok('看板待办统计与待办列表一致', board.open_escalations === todos.body.items.length, {
    board: board.open_escalations, todos: todos.body.items.length,
  });
  ok('失败项仍在待办', todos.body.items.some(item => item.id === wangFollow.id && item.state === 'failed'));
  const recovered = await resolve(wangFollow.id, 'done', '后续人工确认安全');
  ok('失败项可以由管理员继续完成', recovered.status === 200 && recovered.body.state === 'done', recovered);
  ok('继续完成保留原失败审计', recovered.body.note.includes('仍未联系上') && recovered.body.note.includes('后续人工确认安全'));
  ok('已完成项重复结案 409', (await resolve(wangFollow.id, 'done')).status === 409);

  const liuUnmet = await api.request('POST', '/functions/v1/app/api/checkin', {
    household_id: HOUSEHOLDS.liu, date: TODAY, slot: 'evening', outcome: 'unmet',
  }, { actor: 'wu' });
  const adminLiu = await boardHousehold(HOUSEHOLDS.liu);
  const familyLiu = await api.request('GET', `/functions/v1/app/api/family?household=${HOUSEHOLDS.liu}`, undefined, { actor: 'family_wang' });
  const familyNotice = familyLiu.body.escalations.find(item => item.action === 'family_notice');
  ok('家属看到与看板一致的红色', adminLiu.state === 'red' && familyLiu.body.household.state === 'red');
  ok('家属看到新人工待办', familyLiu.body.escalations.some(item => item.action === 'manual_followup'));
  ok('家属侧待通知为未发送', familyNotice?.notification_status === 'not_sent', familyNotice);
  ok('预置 family_call/done 仅标送达未核验', familyLiu.body.escalations.some(item => item.action === 'family_call' && item.notification_status === 'manual_unverified'));
  ok('家属能看到新巡查结果', familyLiu.body.patrols.some(item => item.id === liuUnmet.body.patrol.id && item.outcome === 'unmet'));

  const pausedBoard = await boardHousehold(HOUSEHOLDS.zhou);
  const pausedTasks = await api.request('GET', `/functions/v1/app/api/tasks?slot=evening`, undefined, { actor: 'admin' });
  const pausedDetail = await api.request('GET', `/functions/v1/app/api/family?household=${HOUSEHOLDS.zhou}`, undefined, { actor: 'admin' });
  ok('暂停户恒灰且不派发', pausedBoard.state === 'grey' && !pausedTasks.body.items.some(item => item.household_id === HOUSEHOLDS.zhou) && pausedDetail.body.household.state === 'grey');
  ok('暂停户打卡 409', (await api.request('POST', '/functions/v1/app/api/checkin', {
    household_id: HOUSEHOLDS.zhou, date: TODAY, slot: 'evening', outcome: 'normal',
  }, { actor: 'sun' })).status === 409);

  const noToday = buildSeed(NOW);
  noToday.patrols = noToday.patrols.filter(
    patrol => !(patrol.household_id === HOUSEHOLDS.wang && patrol.patrol_date === TODAY),
  );
  const cross = fixture({ db: memoryDb(noToday), now: () => NOW });
  const wangToday = (await cross.request('GET', `/functions/v1/app/api/board?date=${TODAY}`, undefined, { actor: 'admin' })).body.households.find(h => h.id === HOUSEHOLDS.wang);
  const wangYesterday = (await cross.request('GET', `/functions/v1/app/api/board?date=${YESTERDAY}`, undefined, { actor: 'admin' })).body.households.find(h => h.id === HOUSEHOLDS.wang);
  ok('今日无记录按约定判漏巡', wangToday.state === 'yellow', wangToday);
  ok('昨日记录不污染今日也不误判昨日', wangYesterday.state === 'green', wangYesterday);

  ok('不存在日期打卡 400', (await api.request('POST', '/functions/v1/app/api/checkin', {
    household_id: HOUSEHOLDS.wang, date: '2026-02-30', slot: 'evening', outcome: 'normal',
  }, { actor: 'zheng' })).status === 400);
  ok('不存在日期看板 400', (await api.request('GET', '/functions/v1/app/api/board?date=2026-02-30', undefined, { actor: 'admin' })).status === 400);
  const stale = await api.request('POST', '/functions/v1/app/api/checkin', {
    household_id: HOUSEHOLDS.chen, date: YESTERDAY, slot: 'evening', outcome: 'normal',
  }, { actor: 'sun' });
  ok('非今日打卡 409 且不写入前日', stale.status === 409 && stale.body.error === 'date_not_today', stale);
  ok('未来日期任务 400', (await api.request('GET', '/functions/v1/app/api/tasks?date=2026-11-18&slot=morning', undefined, { actor: 'admin' })).status === 400);

  return suite.finish();
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await run();
  if (process.exitCode) process.exit(process.exitCode);
}
