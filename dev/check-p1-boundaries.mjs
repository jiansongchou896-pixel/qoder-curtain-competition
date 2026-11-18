// 独立边界回归：权限适配契约、旧数据、并发风险、故障与容量边界。
// 仅共享内存 DB；不能证明真实平台 SDK/网关/数据库事务。
import { pathToFileURL } from 'node:url';
import { fixture, memoryDb, BackendError } from './fixture.mjs';
import { buildSeed, HOUSEHOLDS, VOLUNTEERS } from './seed.mjs';
import { createPlatformActorResolver } from '../functions/identity.mjs';
import { createSuite } from './test-kit.mjs';

const NOW = new Date('2026-11-17T01:00:00Z');
const TODAY = '2026-11-17';
const ROOT = '/functions/v1/app/api';
const admin = { actor: 'admin' };
const uuid = i => `12345678-0000-4000-8000-${String(i).padStart(12, '0')}`;
const make = (seed = buildSeed(NOW), options = {}) => fixture({ db: memoryDb(seed), now: () => NOW, ...options });
const write = (api, outcome = 'unmet', actor = 'zheng', household_id = HOUSEHOLDS.wang) =>
  api.request('POST', `${ROOT}/checkin`, { household_id, date: TODAY, slot: 'evening', outcome }, { actor });
const read = (api, path = 'board', actor = 'admin') => api.request('GET', `${ROOT}/${path}`, undefined, { actor });
const resolve = (api, id, resolution = 'done', actor = 'admin') =>
  api.request('POST', `${ROOT}/escalations/${id}/resolve`, { resolution, note: '边界测试人工处置' }, { actor });

export async function run() {
  const suite = createSuite('independent P1 boundaries');
  const { ok } = suite;

  {
    const db = memoryDb(buildSeed(NOW));
    const platform = (requireUser, mappingDb = db) => make(undefined, { db,
      resolver: createPlatformActorResolver({ db: mappingDb, requireUser, BackendError, ingressVerified: true }),
    });
    const correct = await platform(async () => ({ id: 'local-zheng', role: 'admin', household_ids: null })).request(
      'POST', `${ROOT}/checkin`, { household_id: HOUSEHOLDS.wang, date: TODAY, slot: 'evening', outcome: 'normal', volunteer_id: VOLUNTEERS.wu });
    ok('平台 id 契约记录合法 A 角，忽略平台对象额外 role', correct.status === 200 && correct.body.patrol.volunteer_id === VOLUNTEERS.zheng, correct);
    ok('平台 id 适配范围禁止写未分配户', (await platform(() => ({ id: 'local-zheng' })).request(
      'POST', `${ROOT}/checkin`, { household_id: HOUSEHOLDS.chen, date: TODAY, slot: 'evening', outcome: 'normal' })).status === 403);
    ok('旧 user_id 形状不被误认为已认证', (await read(platform(() => ({ user_id: 'local-admin' })), 'me')).status === 401);
    const missingTables = { from() { throw new Error('mapping unavailable'); } };
    ok('映射库缺失明确 503', (await read(platform(() => ({ id: 'local-admin' }), missingTables), 'me')).status === 503);
    const bad = buildSeed(NOW);
    bad.people.find(p => p.id === VOLUNTEERS.zheng).role = 'owner';
    ok('未知角色不能获得默认全户权限', (await read(make(bad), 'me', 'zheng')).status === 403);
    const many = buildSeed(NOW);
    many.family_links = Array.from({ length: 1001 }, (_, i) => ({ ...many.family_links[0], id: uuid(i) }));
    const overflow = await read(make(many), 'family-households', 'family_wang');
    ok('身份绑定满界限明确失败，不静默缩小权限', overflow.status === 503 && overflow.body.error === 'identity_scope_too_large', overflow);

    // 记录查询 predicates，确认家属路径无需加载社区全表再裁剪。
    const queries = [];
    const trackedDb = { from(table) {
      const query = db.from(table);
      const eq = query.eq;
      const record = { table, predicates: [] };
      queries.push(record);
      query.eq = (key, value) => { record.predicates.push([key, value]); return eq.call(query, key, value); };
      return query;
    } };
    const tracked = fixture({ db: trackedDb, now: () => NOW });
    await read(tracked, 'family-households', 'family_wang');
    await read(tracked, 'summary', 'family_wang');
    await read(tracked, `family?household=${HOUSEHOLDS.liu}`, 'family_wang');
    ok('家属各路径只查询授权户，从不加载全社区户/巡查/异常',
      queries.filter(q => ['households', 'patrols', 'escalations'].includes(q.table)).every(q =>
        q.predicates.some(([key, value]) => key === (q.table === 'households' ? 'id' : 'household_id') && value === HOUSEHOLDS.liu)), queries);
    ok('家属不能人工结案', (await resolve(tracked, uuid(1), 'done', 'family_wang')).status === 403);
  }

  {
    const seed = buildSeed(NOW);
    // UUID 顺序与门牌排序相反；按户断言，不能只断言颜色总数。
    seed.households.forEach((h, i) => { h.building = String(9 - i); });
    const board = (await read(make(seed))).body;
    const expected = new Map([[HOUSEHOLDS.wang, 'green'], [HOUSEHOLDS.li, 'green'],
      [HOUSEHOLDS.chen, 'yellow'], [HOUSEHOLDS.zhao, 'orange'], [HOUSEHOLDS.liu, 'red'], [HOUSEHOLDS.zhou, 'grey']]);
    ok('门牌重排后每户颜色仍绑定正确 ID', board.households.every(h => h.state === expected.get(h.id)), board.households);
    const invalid = buildSeed(NOW);
    invalid.households[0].open_time = '25:10';
    ok('无效约定时间不显示平安', (await read(make(invalid))).body.households.find(h => h.id === HOUSEHOLDS.wang).state === 'orange');
    const incomplete = buildSeed(NOW);
    incomplete.escalations = incomplete.escalations.filter(e => e.household_id !== HOUSEHOLDS.liu || e.action === 'family_call');
    ok('仅通知家属完成不能替代 unmet 人工安全跟进',
      (await read(make(incomplete))).body.households.find(h => h.id === HOUSEHOLDS.liu).state === 'red');
  }

  {
    const seed = buildSeed(NOW);
    const old = seed.patrols.find(p => p.household_id === HOUSEHOLDS.wang && p.patrol_date === TODAY);
    const api = make(seed);
    const normal = await api.request('POST', `${ROOT}/checkin`, { household_id: HOUSEHOLDS.wang, date: TODAY, slot: 'morning', outcome: 'normal' }, { actor: 'wu' });
    ok('单条旧随机主键保留原 ID', normal.status === 200 && normal.body.patrol.id === old.id && !normal.body.created);
    const duplicates = buildSeed(NOW);
    duplicates.patrols.push({ ...old, id: uuid(999), outcome: 'unmet' });
    const duplicateApi = make(duplicates);
    const before = JSON.stringify(duplicateApi.db.dump());
    const result = await duplicateApi.request('POST', `${ROOT}/checkin`, { household_id: HOUSEHOLDS.wang, date: TODAY, slot: 'morning', outcome: 'normal' }, admin);
    ok('旧重复数据阻断写入，不选正常行覆盖异常', result.status === 409 && result.body.error === 'legacy_duplicates_pending', result);
    ok('重复冲突不改任何原数据', before === JSON.stringify(duplicateApi.db.dump()));
    for (const path of ['board', 'tasks', 'summary', 'family-households', `family?household=${HOUSEHOLDS.wang}`]) {
      const blocked = await read(duplicateApi, path);
      ok(`旧重复数据 ${path} 不返回伪一致状态`, blocked.status === 409 && blocked.body.error === 'legacy_duplicates_pending', blocked);
    }
    const crowded = buildSeed(NOW);
    crowded.patrols = Array.from({ length: 1001 }, (_, i) => ({ ...old, id: uuid(i) }));
    const bounded = make(crowded);
    const response = await bounded.request('POST', `${ROOT}/checkin`, { household_id: HOUSEHOLDS.wang, date: TODAY, slot: 'morning', outcome: 'normal' }, admin);
    ok('超界限查重明确失败而非取前 100 条', response.status === 503 && response.body.error === 'result_too_large');
    ok('超界限查重没有写入', bounded.db.dump().patrols.length === 1001 && bounded.db.dump().patrols.every(p => p.note === old.note));
  }

  {
    const api = make();
    const first = await write(api);
    for (const event of first.body.events) await resolve(api, event.id);
    const done = (await read(api)).body.households.find(h => h.id === HOUSEHOLDS.wang);
    ok('跟进与通知人工完成后当日异常可解除', done.state === 'green', done);
    const again = await write(api);
    ok('再次未达成重开原任务而非沿用旧完成', again.body.state === 'red' && again.body.events.every(e => e.state === 'todo'));
    ok('重开仍是同一组去重 ID', again.body.events.every(e => first.body.events.some(old => old.id === e.id)));
    ok('重开保留人工审计', again.body.events.every(e => e.note.includes('边界测试人工处置') && e.note.includes('再次观察')));
    const family = await read(api, `family?household=${HOUSEHOLDS.wang}`, 'family_li');
    ok('混合 Z 与 +08:00 时间按真实时间排序，新记录排第一', family.body.patrols[0].id === again.body.patrol.id, family.body.patrols);

    const two = fixture({ db: api.db, now: () => NOW });
    const task = again.body.events[0];
    const resolutions = await Promise.all([resolve(api, task.id), resolve(two, task.id, 'failed')]);
    ok('两个实例并发人工处置只有一个成功', resolutions.filter(r => r.status === 200).length === 1 && resolutions.filter(r => r.status === 409).length === 1, resolutions);
  }

  {
    const api = make();
    const second = fixture({ db: api.db, now: () => NOW });
    const mixed = await Promise.all([write(api, 'unmet'), write(second, 'normal', 'wu')]);
    ok('跨实例 normal/unmet 并发均成功且仍同一记录', mixed.every(r => r.status === 200) && mixed[0].body.patrol.id === mixed[1].body.patrol.id, mixed);
    const board = await read(api);
    ok('并发 normal 不能覆盖未处理 unmet 风险', board.body.households.find(h => h.id === HOUSEHOLDS.wang).state === 'red');
    const task = api.db.dump().escalations.find(e => e.patrol_id === mixed[0].body.patrol.id && e.action === 'manual_followup');
    ok('并发混合结果仍产生跟进任务', Boolean(task));
    api.db.dump().households.find(h => h.id === HOUSEHOLDS.wang).consent_state = 'paused';
    const paused = await read(api);
    ok('已有异常与巡查的暂停户变灰且保留历史', paused.body.households.find(h => h.id === HOUSEHOLDS.wang).state === 'grey' && api.db.dump().escalations.some(e => e.id === task.id));
    ok('暂停户不派发新任务', !(await read(api, 'tasks')).body.items.some(h => h.household_id === HOUSEHOLDS.wang));
    ok('暂停户拒绝继续处理通知/跟进', (await resolve(api, task.id)).status === 409);
    ok('暂停户历史待办明确暂停', (await read(api, 'todos')).body.items.find(e => e.id === task.id).consent_state === 'paused');
    api.db.dump().households.find(h => h.id === HOUSEHOLDS.wang).consent_state = 'withdrawn';
    ok('退出户仍为灰，拒绝打卡', (await write(api, 'normal')).status === 409 && (await read(api)).body.households.find(h => h.id === HOUSEHOLDS.wang).state === 'grey');
    api.db.dump().households.find(h => h.id === HOUSEHOLDS.wang).consent_state = 'active';
    const tomorrow = fixture({ db: api.db, now: () => new Date('2026-11-17T16:01:00Z') });
    ok('未解决风险跨日保留', (await read(tomorrow)).body.households.find(h => h.id === HOUSEHOLDS.wang).state === 'red');
  }

  {
    // 模拟 SDK 返回明确错误，不模拟真实网络/通知服务。
    const base = memoryDb(buildSeed(NOW));
    let failNotice = true;
    const db = { dump: base.dump, from(table) {
      const query = base.from(table);
      const insert = query.insert;
      query.insert = row => {
        if (table === 'escalations' && row.action === 'family_notice' && failNotice) {
          failNotice = false;
          return Promise.resolve({ data: null, error: { code: 'injected_write_failure', status: 503 } });
        }
        return insert.call(query, row);
      };
      return query;
    } };
    const api = fixture({ db, now: () => NOW });
    const partial = await write(api);
    ok('巡查成功但事件部分失败不能报告完整成功', partial.status === 503 && partial.body.error === 'injected_write_failure', partial);
    ok('部分失败仍显红色而非平安', (await read(api)).body.households.find(h => h.id === HOUSEHOLDS.wang).state === 'red');
    const recovered = await write(api);
    const events = db.dump().escalations.filter(e => e.patrol_id === recovered.body.patrol.id);
    ok('显式重试补齐待办且不重复', recovered.status === 200 && !recovered.body.created && events.length === 2 && new Set(events.map(e => e.action)).size === 2, recovered);
  }

  {
    for (const reverse of [false, true]) {
      const seed = buildSeed(NOW);
      const template = seed.escalations[0];
      seed.escalations = Array.from({ length: 1206 }, (_, i) => ({ ...template, id: uuid(i),
        household_id: seed.households[i % 6].id, patrol_id: uuid(i + 2000), state: 'todo', action: 'manual_review', tier: 5 }));
      if (reverse) seed.escalations.reverse();
      // 其他全集超过 1000 条不应该影响按户/人查找。
      seed.people.push(...Array.from({ length: 1100 }, (_, i) => ({ ...seed.people[0], id: uuid(i + 5000) })));
      seed.assignments.push(...Array.from({ length: 1100 }, (_, i) => ({ ...seed.assignments[0], id: uuid(i + 7000), household_id: uuid(i + 9000) })));
      const api = make(seed);
      const board = await read(api);
      const todos = await read(api, 'todos');
      ok(`1206 条未完成任务跨户统计完整（reverse=${reverse}）`, board.status === 200 && board.body.open_escalations === 1206 && todos.body.items.length === 1206);
      ok(`超过 1000 条目录按人户查询仍正确（reverse=${reverse}）`, board.body.households.find(h => h.id === HOUSEHOLDS.wang).volunteer_a === '郑晓红（样例）');
    }
    const seed = buildSeed(NOW);
    seed.escalations = Array.from({ length: 1001 }, (_, i) => ({ ...seed.escalations[0], id: uuid(i), state: 'todo' }));
    const api = make(seed);
    for (const path of ['board', 'todos']) {
      const result = await read(api, path);
      ok(`单户同状态超过界限 ${path} 明确 503`, result.status === 503 && result.body.error === 'result_too_large' && !result.body.items && !result.body.households, result);
    }
  }

  return suite.finish();
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await run();
