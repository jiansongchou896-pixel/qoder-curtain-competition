// P1-1/P2 相关：上海业务日期、日界线、班次、约定截止与真实日期校验。
import { pathToFileURL } from 'node:url';
import { fixture, memoryDb } from './fixture.mjs';
import { buildSeed, HOUSEHOLDS } from './seed.mjs';
import {
  businessDate,
  isValidDate,
  suggestedSlot,
} from '../functions/domain.mjs';
import { createSuite } from './test-kit.mjs';

export async function run() {
  const suite = createSuite('time / Shanghai business day');
  const { ok } = suite;

  ok('上海 23:59 仍是当日', businessDate(new Date('2026-11-17T15:59:00Z')) === '2026-11-17');
  ok('上海 00:00 进入次日', businessDate(new Date('2026-11-17T16:00:00Z')) === '2026-11-18');
  ok('14:59 默认为早班', suggestedSlot(new Date('2026-11-17T06:59:00Z')) === 'morning');
  ok('15:00 默认为晚班', suggestedSlot(new Date('2026-11-17T07:00:00Z')) === 'evening');
  ok('闰日 2028-02-29 合法', isValidDate('2028-02-29'));
  ok('2026-02-29 非法', !isValidDate('2026-02-29'));
  ok('2026-02-30 非法', !isValidDate('2026-02-30'));
  ok('2026-13-01 非法', !isValidDate('2026-13-01'));

  {
    const now = new Date('2026-11-17T16:30:00Z'); // 上海 11-18 00:30
    const api = fixture({ db: memoryDb(buildSeed(now)), now: () => now });
    const tasks = await api.request(
      'GET',
      '/functions/v1/app/api/tasks',
      undefined,
      { actor: 'admin' },
    );
    ok(
      '上海凌晨默认任务日期为次日',
      tasks.status === 200 && tasks.body.date === '2026-11-18' && tasks.body.slot === 'morning',
      tasks.body,
    );
    const board = await api.request('GET', '/functions/v1/app/api/board', undefined, {
      actor: 'admin',
    });
    ok('上海凌晨看板日期为次日', board.body.date === '2026-11-18', board.body.date);
  }

  {
    let now = new Date('2026-11-16T23:59:00Z'); // 上海 11-17 07:59
    const seed = buildSeed(now);
    seed.patrols = seed.patrols.filter(
      row => !(row.household_id === HOUSEHOLDS.zhao && row.patrol_date === '2026-11-17'),
    );
    seed.escalations = seed.escalations.filter(
      row => row.household_id !== HOUSEHOLDS.zhao,
    );
    const api = fixture({ db: memoryDb(seed), now: () => now });
    const stateAt = async () =>
      (await api.request('GET', '/functions/v1/app/api/board?date=2026-11-17', undefined, {
        actor: 'admin',
      })).body.households.find(h => h.id === HOUSEHOLDS.zhao).state;
    ok('08:00 约定在 07:59 不判漏巡', (await stateAt()) === 'green');
    now = new Date('2026-11-17T00:00:00Z');
    ok('07:59 到 08:00 业务日期与班次保持，尚未超过宽限',
      (await stateAt()) === 'green' && businessDate(now) === '2026-11-17' && suggestedSlot(now) === 'morning');
    now = new Date('2026-11-17T00:14:00Z'); // 08:14，宽限内
    ok('08:14 仍在 15 分钟宽限内', (await stateAt()) === 'green');
    now = new Date('2026-11-17T00:15:00Z');
    ok('08:15 恰好宽限边界不判漏巡', (await stateAt()) === 'green');
    now = new Date('2026-11-17T00:16:00Z'); // 08:16，超过约定+15
    ok('08:16 超过约定+宽限判漏巡', (await stateAt()) === 'yellow');
  }

  {
    let now = new Date('2026-11-17T15:59:00Z'); // 上海 11-17 23:59
    const seed = buildSeed(now);
    const api = fixture({ db: memoryDb(seed), now: () => now });
    const late = (await api.request('GET', '/functions/v1/app/api/board?date=2026-11-17', undefined, {
      actor: 'admin',
    })).body.households.find(h => h.id === HOUSEHOLDS.wang);
    ok('23:59 未打晚班仍为当日漏巡', late.state === 'yellow', late);
    const staleTasks = await api.request(
      'GET',
      '/functions/v1/app/api/tasks?date=2026-11-17&slot=evening',
      undefined,
      { actor: 'admin' },
    );
    now = new Date('2026-11-17T16:01:00Z'); // 上海 11-18 00:01
    const cross = (await api.request('GET', '/functions/v1/app/api/board?date=2026-11-18', undefined, {
      actor: 'admin',
    })).body.households.find(h => h.id === HOUSEHOLDS.wang);
    ok('跨日后新一天不被昨日漏巡污染', cross.state === 'green', cross);
    const staleWrite = await api.request('POST', '/functions/v1/app/api/checkin', {
      household_id: HOUSEHOLDS.wang,
      date: staleTasks.body.date,
      slot: 'evening',
      outcome: 'normal',
    }, { actor: 'zheng' });
    ok('跨日旧页面提交被拒绝', staleWrite.status === 409 && staleWrite.body.error === 'date_not_today', staleWrite);
    const newWrite = await api.request('POST', '/functions/v1/app/api/checkin', {
      household_id: HOUSEHOLDS.wang,
      date: '2026-11-18',
      slot: 'evening',
      outcome: 'normal',
    }, { actor: 'zheng' });
    ok('当日新日期可正常提交', newWrite.status === 200, newWrite);
  }

  return suite.finish();
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await run();
  if (process.exitCode) process.exit(process.exitCode);
}
