// P1-3：两个独立 application 实例共享同一 db 的并发写入。
import { pathToFileURL } from 'node:url';
import { fixture, memoryDb } from './fixture.mjs';
import { buildSeed, HOUSEHOLDS } from './seed.mjs';
import { createSuite } from './test-kit.mjs';

const NOW = new Date('2026-11-17T01:00:00Z');
const TODAY = '2026-11-17';

export async function run() {
  const suite = createSuite('P1-3 shared-db concurrency');
  const { ok } = suite;

  {
    const db = memoryDb(buildSeed(NOW));
    const first = fixture({ db, now: () => NOW });
    const second = fixture({ db, now: () => NOW });
    const body = {
      household_id: HOUSEHOLDS.wang,
      date: TODAY,
      slot: 'evening',
      outcome: 'normal',
    };
    const results = await Promise.all([
      first.request('POST', '/functions/v1/app/api/checkin', body, { actor: 'zheng' }),
      second.request('POST', '/functions/v1/app/api/checkin', body, { actor: 'wu' }),
    ]);
    const rows = db
      .dump()
      .patrols.filter(
        row =>
          row.household_id === HOUSEHOLDS.wang &&
          row.patrol_date === TODAY &&
          row.slot === 'evening',
      );
    ok('并发首写均成功', results.every(result => result.status === 200), results);
    ok('并发首写仅一条记录', rows.length === 1, rows);
    ok('并发首写返回同一 ID', results[0].body.patrol.id === results[1].body.patrol.id, {
      a: results[0].body.patrol.id,
      b: results[1].body.patrol.id,
    });
    ok('只有一个赢家标记 created', results.filter(result => result.body.created).length === 1, results.map(result => result.body.created));
    ok(
      '记录真实操作者之一',
      [results[0].body.patrol.volunteer_id, results[1].body.patrol.volunteer_id].includes(
        rows[0].volunteer_id,
      ),
    );
  }

  {
    const db = memoryDb(buildSeed(NOW));
    const first = fixture({ db, now: () => NOW });
    const second = fixture({ db, now: () => NOW });
    const existing = db
      .dump()
      .patrols.find(
        row =>
          row.household_id === HOUSEHOLDS.wang &&
          row.patrol_date === TODAY &&
          row.slot === 'morning',
      );
    const results = await Promise.all([
      first.request('POST', '/functions/v1/app/api/checkin', {
        household_id: HOUSEHOLDS.wang,
        date: TODAY,
        slot: 'morning',
        outcome: 'normal',
        note: '设备 A',
      }, { actor: 'zheng' }),
      second.request('POST', '/functions/v1/app/api/checkin', {
        household_id: HOUSEHOLDS.wang,
        date: TODAY,
        slot: 'morning',
        outcome: 'normal',
        note: '设备 B',
      }, { actor: 'wu' }),
    ]);
    const rows = db
      .dump()
      .patrols.filter(
        row =>
          row.household_id === HOUSEHOLDS.wang &&
          row.patrol_date === TODAY &&
          row.slot === 'morning',
      );
    ok('并发更新同一既有记录均成功', results.every(result => result.status === 200), results);
    ok('并发更新后仍只有一行', rows.length === 1, rows);
    ok('并发更新指向既有 canonical ID', results.every(result => result.body.patrol.id === existing.id), {
      existing: existing.id,
      results: results.map(result => result.body.patrol.id),
    });
  }

  {
    const db = memoryDb(buildSeed(NOW));
    const first = fixture({ db, now: () => NOW });
    const second = fixture({ db, now: () => NOW });
    const body = {
      household_id: HOUSEHOLDS.li,
      date: TODAY,
      slot: 'evening',
      outcome: 'unmet',
    };
    const results = await Promise.all([
      first.request('POST', '/functions/v1/app/api/checkin', body, { actor: 'zheng' }),
      second.request('POST', '/functions/v1/app/api/checkin', body, { actor: 'sun' }),
    ]);
    const rows = db
      .dump()
      .patrols.filter(
        row =>
          row.household_id === HOUSEHOLDS.li &&
          row.patrol_date === TODAY &&
          row.slot === 'evening',
      );
    const patrolId = rows[0]?.id;
    const events = db.dump().escalations.filter(item => item.patrol_id === patrolId);
    ok('并发未达成双方均成功', results.every(result => result.status === 200), results);
    ok('并发未达成仅一条巡查', rows.length === 1, rows);
    ok('并发未达成人工跟进不重复', events.filter(item => item.action === 'manual_followup').length === 1, events);
    ok('并发未达成家庭待通知不重复', events.filter(item => item.action === 'family_notice').length === 1, events);
    ok(
      '双方返回同一异常事件',
      results[0].body.events?.[0]?.id === results[1].body.events?.[0]?.id,
      results.map(result => result.body.events),
    );
  }

  return suite.finish();
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await run();
  if (process.exitCode) process.exit(process.exitCode);
}
