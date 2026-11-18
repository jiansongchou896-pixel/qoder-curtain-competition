// 重复提交、重放与新意图的回归：区分同一观察单、未闭环归并与结案后再报。
import { pathToFileURL } from 'node:url';
import { fixture, memoryDb } from './fixture.mjs';
import { buildSeed, HOUSEHOLDS } from './seed.mjs';
import { createSuite } from './test-kit.mjs';

const NOW = new Date('2026-11-17T01:00:00Z');
const TODAY = '2026-11-17';
const ROOT = '/functions/v1/app/api';
const R1 = '11111111-2222-4333-8444-555555555555';
const R2 = '11111111-2222-4333-8444-666666666666';
const R3 = '11111111-2222-4333-8444-777777777777';

export async function run() {
  const suite = createSuite('P1 replay / new intent / history');
  const { ok } = suite;
  const make = () => fixture({ db: memoryDb(buildSeed(NOW)), now: () => NOW });
  const checkin = (api, reportId, outcome = 'unmet') =>
    api.request(
      'POST',
      `${ROOT}/checkin`,
      {
        household_id: HOUSEHOLDS.wang,
        date: TODAY,
        slot: 'evening',
        outcome,
        ...(reportId ? { report_id: reportId } : {}),
      },
      { actor: 'zheng' },
    );
  const resolve = (api, id, resolution = 'done', note = '人工处置') =>
    api.request(
      'POST',
      `${ROOT}/escalations/${id}/resolve`,
      { resolution, note },
      { actor: 'admin' },
    );
  const stateOf = async api =>
    (await api.request('GET', `${ROOT}/board`, undefined, { actor: 'admin' }))
      .body.households.find(household => household.id === HOUSEHOLDS.wang).state;
  const eventsOf = (api, patrolId) =>
    api.db.dump().escalations.filter(item => item.patrol_id === patrolId);

  {
    const api = make();
    const first = await checkin(api, R1);
    const ids = first.body.events.map(item => item.id).sort();
    const repeat = await checkin(api, R1);
    ok(
      '同一观察单在待办期重放：不重复建单、仍为红色',
      repeat.status === 200 &&
        repeat.body.state === 'red' &&
        JSON.stringify(repeat.body.events.map(item => item.id).sort()) === JSON.stringify(ids) &&
        eventsOf(api, first.body.patrol.id).length === 2,
      { repeat: repeat.body.events, stored: eventsOf(api, first.body.patrol.id) },
    );

    for (const event of first.body.events) {
      ok(`关闭 ${event.action}`, (await resolve(api, event.id, 'done', `关闭-${event.action}`)).status === 200);
    }
    ok('全部关闭后当日可解除', (await stateOf(api)) === 'green');

    const replay = await checkin(api, R1);
    ok(
      '同一观察单在结案后重放：不重开、不新增、不制造新风险',
      replay.status === 200 &&
        replay.body.state === 'green' &&
        replay.body.events.every(item => item.state === 'done') &&
        eventsOf(api, first.body.patrol.id).length === 2,
      replay.body,
    );

    const fresh = await checkin(api, R2);
    const freshIds = fresh.body.events.map(item => item.id);
    const stored = eventsOf(api, first.body.patrol.id);
    ok(
      '结案后新观察单创建新待办并回到红色',
      fresh.status === 200 &&
        fresh.body.state === 'red' &&
        fresh.body.events.every(item => item.state === 'todo') &&
        fresh.body.events.every(item => (item.note ?? '').includes(`观察单：${R2}`)),
      fresh.body,
    );
    ok(
      '新意图使用新事件，旧结案历史保留',
      freshIds.every(id => !ids.includes(id)) &&
        stored.length === 4 &&
        stored.filter(item => ids.includes(item.id)).every(item =>
          item.state === 'done' && item.note.includes('关闭-'),
        ),
      stored,
    );

    const freshRepeat = await checkin(api, R2);
    ok(
      '新观察单在待办期重复提交仍不重复',
      freshRepeat.status === 200 &&
        eventsOf(api, first.body.patrol.id).length === 4 &&
        JSON.stringify(freshRepeat.body.events.map(item => item.id).sort()) ===
          JSON.stringify([...freshIds].sort()),
      freshRepeat.body,
    );
  }

  {
    const api = make();
    const first = await checkin(api, null);
    const ids = first.body.events.map(item => item.id).sort();
    const repeat = await checkin(api, null);
    ok(
      '无观察单重复提交在待办期归并不重复',
      repeat.status === 200 &&
        eventsOf(api, first.body.patrol.id).length === 2 &&
        JSON.stringify(repeat.body.events.map(item => item.id).sort()) === JSON.stringify(ids),
      repeat.body,
    );
    for (const event of first.body.events) {
      await resolve(api, event.id, 'done', '首轮关闭');
    }
    const again = await checkin(api, null);
    ok(
      '无观察单结案后再报：重开同一事件并回到红色',
      again.status === 200 &&
        again.body.state === 'red' &&
        again.body.events.every(item => item.state === 'todo') &&
        JSON.stringify(again.body.events.map(item => item.id).sort()) === JSON.stringify(ids) &&
        eventsOf(api, first.body.patrol.id).length === 2,
      again.body,
    );
    ok(
      '重开追加再次观察并保留首轮人工审计',
      again.body.events.every(item =>
        item.note.includes('首轮关闭') && item.note.includes('再次观察'),
      ),
      again.body.events,
    );
  }

  {
    const api = make();
    const first = await checkin(api, R1);
    const followup = first.body.events.find(item => item.action === 'manual_followup');
    ok('标记失败后仍为红色', (await resolve(api, followup.id, 'failed', '未联系上')).status === 200 && (await stateOf(api)) === 'red');
    const recovered = await resolve(api, followup.id, 'done', '后续确认安全');
    ok(
      '失败项可再次人工完成',
      recovered.status === 200 &&
        recovered.body.state === 'done' &&
        recovered.body.note.includes('未联系上') &&
        recovered.body.note.includes('后续确认安全'),
      recovered.body,
    );
    ok('已完成项再次处置 409', (await resolve(api, followup.id, 'done')).status === 409);
  }

  {
    const api = make();
    const bad = await api.request(
      'POST',
      `${ROOT}/checkin`,
      { household_id: HOUSEHOLDS.wang, date: TODAY, slot: 'evening', outcome: 'unmet', report_id: 'not-a-uuid' },
      { actor: 'zheng' },
    );
    ok('非法观察单标识 400', bad.status === 400 && bad.body.error === 'invalid_input', bad);
  }

  {
    const api = make();
    const second = fixture({ db: api.db, now: () => NOW });
    const [left, right] = await Promise.all([checkin(api, R1), checkin(second, R1)]);
    const patrolId = left.body.patrol.id;
    ok(
      '同一观察单并发提交：均成功、同一巡查、只建一组待办',
      left.status === 200 &&
        right.status === 200 &&
        left.body.patrol.id === right.body.patrol.id &&
        eventsOf(api, patrolId).length === 2,
      { left: left.status, right: right.status, stored: eventsOf(api, patrolId) },
    );
  }

  {
    const api = make();
    const second = fixture({ db: api.db, now: () => NOW });
    const [left, right] = await Promise.all([checkin(api, R1), checkin(second, R2)]);
    const patrolId = left.body.patrol.id;
    const open = eventsOf(api, patrolId).filter(item => item.state === 'todo');
    ok(
      '不同观察单并发首报：仍收敛为每个动作一条待办',
      left.status === 200 &&
        right.status === 200 &&
        left.body.patrol.id === right.body.patrol.id &&
        open.filter(item => item.action === 'manual_followup').length === 1 &&
        open.filter(item => item.action === 'family_notice').length === 1 &&
        open.length === 2,
      { left: left.status, right: right.status, open },
    );
  }

  {
    const api = make();
    const first = await checkin(api, R1);
    const firstIds = first.body.events.map(item => item.id);
    for (const event of first.body.events) await resolve(api, event.id, 'done', '首轮关闭');
    const second = fixture({ db: api.db, now: () => NOW });
    const [left, right] = await Promise.all([checkin(api, R2), checkin(second, R3)]);
    const stored = eventsOf(api, first.body.patrol.id);
    const open = stored.filter(item => item.state === 'todo');
    ok(
      '结案后不同观察单并发再报：只生成一组新待办并回到红色',
      left.status === 200 &&
        right.status === 200 &&
        (await stateOf(api)) === 'red' &&
        open.filter(item => item.action === 'manual_followup').length === 1 &&
        open.filter(item => item.action === 'family_notice').length === 1 &&
        open.length === 2,
      { left: left.status, right: right.status, open },
    );
    ok(
      '并发再报保留首轮结案行',
      stored.filter(item => firstIds.includes(item.id)).every(item => item.state === 'done') &&
        stored.length === 4,
      stored,
    );
  }

  {
    let consistent = 0;
    const outcomes = [];
    for (let index = 0; index < 12; index += 1) {
      const api = make();
      const first = await checkin(api, R1);
      const followup = first.body.events.find(item => item.action === 'manual_followup');
      const second = fixture({ db: api.db, now: () => NOW });
      const [closed, reported] = await Promise.all([
        resolve(api, followup.id, 'done', '并发人工结案'),
        checkin(second, R2),
      ]);
      const stored = eventsOf(api, first.body.patrol.id);
      const openFollowups = stored.filter(
        item => item.action === 'manual_followup' && item.state !== 'done',
      );
      const uniqueOpen = ['manual_followup', 'family_notice'].every(action =>
        stored.filter(item => item.action === action && item.state !== 'done').length <= 1,
      );
      const accepted = reported.status === 200;
      const noLostRisk = !accepted || reported.body.state === 'red' || stored.every(item => item.state === 'done');
      const valid = [200, 409].includes(closed.status) && [200, 409].includes(reported.status) &&
        uniqueOpen && noLostRisk && openFollowups.length <= 1;
      if (valid) consistent += 1;
      else outcomes.push({ closed: closed.status, reported: reported.status, state: reported.body?.state, stored });
    }
    ok(
      '并发人工结案与再报：不重复开放、不把新意图错误接受为已处理',
      consistent === 12,
      outcomes,
    );
  }

  {
    const api = make();
    const second = fixture({ db: api.db, now: () => NOW });
    const first = await checkin(api, null);
    for (const event of first.body.events) await resolve(api, event.id, 'done', '并发前关闭');
    const [left, right] = await Promise.all([checkin(api, null), checkin(second, null)]);
    ok(
      '无观察单并发再报：重开收敛且不重复',
      left.status === 200 &&
        right.status === 200 &&
        eventsOf(api, first.body.patrol.id).length === 2 &&
        (await stateOf(api)) === 'red',
      { left: left.body, right: right.body },
    );
  }

  return suite.finish();
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await run();
