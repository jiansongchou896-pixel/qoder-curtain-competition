// P1-4：超过 1000 行、不同顺序下的任务/家属记录/待办/查重，以及超限显式失败。
import { pathToFileURL } from 'node:url';
import { fixture, memoryDb } from './fixture.mjs';
import { buildSeed, HOUSEHOLDS } from './seed.mjs';
import { createSuite } from './test-kit.mjs';

const NOW = new Date('2026-11-17T01:00:00Z');
const TODAY = '2026-11-17';

const uuid = (prefix, index) =>
  `${prefix}-0000-4000-8000-${String(index).padStart(12, '0')}`;

const patrolRow = (index, overrides = {}) => ({
  id: uuid('aaaaaaaa', index),
  household_id: HOUSEHOLDS.wang,
  volunteer_id: 'aaaaaaaa-0001-4000-8000-000000000001',
  patrol_date: '2020-01-01',
  slot: index % 2 === 0 ? 'morning' : 'evening',
  outcome: 'normal',
  note: null,
  checked_at: new Date(Date.UTC(2020, 0, 1, 0, 0, index)).toISOString(),
  created_at: new Date(Date.UTC(2020, 0, 1, 0, 0, index)).toISOString(),
  ...overrides,
});

export async function run() {
  const suite = createSuite('P1-4 bounded / complete queries');
  const { ok } = suite;
  const make = (seed, options = {}) =>
    fixture({ db: memoryDb(seed), now: () => NOW, ...options });

  {
    const seed = buildSeed(NOW);
    const template = seed.patrols[0];
    seed.patrols = Array.from({ length: 1200 }, (_, index) =>
      patrolRow(index),
    ).concat([
      {
        ...template,
        id: uuid('bbbbbbbb', 9999),
        household_id: HOUSEHOLDS.wang,
        patrol_date: TODAY,
        slot: 'evening',
        outcome: 'normal',
        checked_at: `${TODAY}T18:31:00+08:00`,
      },
    ]);
    const api = make(seed);
    const tasks = await api.request(
      'GET',
      `/functions/v1/app/api/tasks?date=${TODAY}&slot=evening`,
      undefined,
      { actor: 'admin' },
    );
    const wang = tasks.body.items.find(item => item.household_id === HOUSEHOLDS.wang);
    ok('第 1001 行后的今日记录仍出现在任务', wang?.outcome === 'normal', wang);
    const board = await api.request(
      'GET',
      `/functions/v1/app/api/board?date=${TODAY}`,
      undefined,
      { actor: 'admin' },
    );
    ok(
      '看板不被历史行截断',
      board.status === 200 &&
        board.body.households.find(h => h.id === HOUSEHOLDS.wang)?.evening === 'normal',
      board.body?.households?.find(h => h.id === HOUSEHOLDS.wang),
    );
  }

  {
    const seed = buildSeed(NOW);
    const history = Array.from({ length: 1200 }, (_, index) =>
      patrolRow(index, {
        household_id: HOUSEHOLDS.liu,
        checked_at: new Date(Date.UTC(2020, 0, 1, 0, 0, index)).toISOString(),
        created_at: new Date(Date.UTC(2020, 0, 1, 0, 0, index)).toISOString(),
      }),
    );
    seed.patrols = history.slice().reverse();
    const api = make(seed);
    const family = await api.request(
      'GET',
      `/functions/v1/app/api/family?household=${HOUSEHOLDS.liu}`,
      undefined,
      { actor: 'family_wang' },
    );
    const times = family.body.patrols.map(item => item.checked_at);
    ok('家属最近记录返回 14 条', family.body.patrols.length === 14, family.body.patrols.length);
    ok(
      '家属最近记录按时间倒序且取到最新',
      times.every((time, index) => index === 0 || times[index - 1] >= time) &&
        family.body.patrols[0].id === uuid('aaaaaaaa', 1199),
      times,
    );
    ok(
      '家属最近记录不含第 1186 之前',
      !family.body.patrols.some(item => item.id === uuid('aaaaaaaa', 1185)),
    );

    const seedAsc = buildSeed(NOW);
    seedAsc.patrols = history.slice();
    const asc = await make(seedAsc).request(
      'GET',
      `/functions/v1/app/api/family?household=${HOUSEHOLDS.liu}`,
      undefined,
      { actor: 'family_wang' },
    );
    ok(
      '不同插入顺序得到同一最近集合',
      JSON.stringify(asc.body.patrols.map(item => item.id)) ===
        JSON.stringify(family.body.patrols.map(item => item.id)),
    );
  }

  {
    const seed = buildSeed(NOW);
    const template = seed.escalations[0];
    seed.escalations = Array.from({ length: 1200 }, (_, index) => ({
      ...template,
      id: uuid('cccccccc', index),
      patrol_id: uuid('dddddddd', index),
      household_id: HOUSEHOLDS.wang,
      tier: 5,
      action: 'elder_call',
      state: index < 1100 ? 'done' : 'todo',
      note: index < 1100 ? '已完成历史' : '待人工处理',
    }));
    const api = make(seed);
    const board = await api.request(
      'GET',
      `/functions/v1/app/api/board?date=${TODAY}`,
      undefined,
      { actor: 'admin' },
    );
    const todos = await api.request('GET', '/functions/v1/app/api/todos', undefined, {
      actor: 'admin',
    });
    ok('超 1000 条时待办统计完整', board.body.open_escalations === 100, board.body.open_escalations);
    ok('超 1000 条时待办列表完整', todos.body.items.length === 100, todos.body.items.length);
    ok(
      '待办列表不含已完成历史',
      todos.body.items.every(item => item.state === 'todo'),
    );
  }

  {
    const seed = buildSeed(NOW);
    seed.patrols = Array.from({ length: 1200 }, (_, index) =>
      patrolRow(index), // 日期均为 2020-01-01
    ).concat(seed.patrols);
    const api = make(seed);
    const before = api.db
      .dump()
      .patrols.filter(
        row =>
          row.household_id === HOUSEHOLDS.wang &&
          row.patrol_date === TODAY &&
          row.slot === 'morning',
      );
    const result = await api.request('POST', '/functions/v1/app/api/checkin', {
      household_id: HOUSEHOLDS.wang,
      date: TODAY,
      slot: 'morning',
      outcome: 'normal',
      note: '超量后补录',
    }, { actor: 'zheng' });
    const after = api.db
      .dump()
      .patrols.filter(
        row =>
          row.household_id === HOUSEHOLDS.wang &&
          row.patrol_date === TODAY &&
          row.slot === 'morning',
      );
    ok('超量历史下仍能查到既有记录', result.status === 200 && result.body.created === false, result.body);
    ok('超量历史下不重复写入', before.length === 1 && after.length === 1, {
      before: before.length,
      after: after.length,
    });
  }

  {
    const seed = buildSeed(NOW);
    seed.households = Array.from({ length: 1005 }, (_, index) => ({
      ...seed.households[0],
      id: uuid('eeeeeeee', index),
      elder_name: `样例${index}`,
      building: String(index % 9),
      room: String(100 + index),
      state: 'green',
    }));
    const api = make(seed);
    const board = await api.request(
      'GET',
      `/functions/v1/app/api/board?date=${TODAY}`,
      undefined,
      { actor: 'admin' },
    );
    ok('未证实分页能力时超过 1000 户明确失败且无部分全集',
      board.status === 503 && board.body.error === 'result_too_large' && !board.body.households, board);
  }

  {
    const seed = buildSeed(NOW);
    seed.households = Array.from({ length: 150 }, (_, index) => ({
      ...seed.households[0],
      id: uuid('ffffffff', index),
      elder_name: `超限${index}`,
    }));
    const api = make(seed, { limits: { maxRows: 100 } });
    const board = await api.request(
      'GET',
      `/functions/v1/app/api/board?date=${TODAY}`,
      undefined,
      { actor: 'admin' },
    );
    ok(
      '超过安全上限显式失败而非部分结果',
      board.status === 503 && board.body.error === 'result_too_large',
      board,
    );
  }

  return suite.finish();
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await run();
  if (process.exitCode) process.exit(process.exitCode);
}
