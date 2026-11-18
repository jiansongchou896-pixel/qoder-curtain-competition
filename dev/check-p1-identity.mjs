// P1-2：可信身份、角色与户范围；本地 dev actor 仅用于明确隔离的测试。
import { pathToFileURL } from 'node:url';
import { BackendError, fixture, memoryDb } from './fixture.mjs';
import { ACTORS, buildSeed, HOUSEHOLDS, VOLUNTEERS } from './seed.mjs';
import { createPlatformActorResolver } from '../functions/identity.mjs';
import { createSuite } from './test-kit.mjs';

const NOW = new Date('2026-11-17T01:00:00Z'); // 上海 2026-11-17 09:00
const TODAY = '2026-11-17';

export async function run() {
  const suite = createSuite('P1-2 identity / role / household scope');
  const { ok } = suite;
  const make = (db = memoryDb(buildSeed(NOW)), options = {}) =>
    fixture({ db, now: () => NOW, ...options });

  const anonymous = make();
  ok('匿名 board 401', (await anonymous.request('GET', '/functions/v1/app/api/board')).status === 401);
  ok('匿名 me 401', (await anonymous.request('GET', '/functions/v1/app/api/me')).status === 401);
  ok('匿名打卡 401', (await anonymous.request('POST', '/functions/v1/app/api/checkin', {
    household_id: HOUSEHOLDS.wang, date: TODAY, slot: 'evening', outcome: 'normal',
  })).status === 401);
  ok(
    '伪造身份头不产生身份',
    (await anonymous.request('GET', '/functions/v1/app/api/board', undefined, {
      headers: { 'x-qoder-user-context': 'Zm9yZ2Vk' },
    })).status === 401,
  );

  const api = make();
  const adminBoard = await api.request('GET', `/functions/v1/app/api/board?date=${TODAY}`, undefined, { actor: 'admin' });
  ok('admin 读取全社区 board', adminBoard.status === 200 && adminBoard.body.total === 6, adminBoard);
  ok('grid 读取全社区 board', (await api.request('GET', '/functions/v1/app/api/board', undefined, { actor: 'grid' })).status === 200);

  const volunteerBoard = await api.request('GET', `/functions/v1/app/api/board?date=${TODAY}`, undefined, { actor: 'zheng' });
  const assigned = new Set([HOUSEHOLDS.wang, HOUSEHOLDS.li, HOUSEHOLDS.liu]);
  ok(
    'volunteer board 仅已分配户',
    volunteerBoard.status === 200 &&
      volunteerBoard.body.households.every(h => assigned.has(h.id)) &&
      volunteerBoard.body.households.length === 3,
    volunteerBoard.body?.households?.map(h => h.id),
  );
  ok(
    'volunteer 待办统计仅己户',
    volunteerBoard.body?.open_escalations === 1,
    volunteerBoard.body?.open_escalations,
  );

  const familyBoard = await api.request('GET', '/functions/v1/app/api/board', undefined, { actor: 'family_wang' });
  ok('family 被拒绝读取全社区 board', familyBoard.status === 403, familyBoard);
  ok('family 被拒绝读取 tasks', (await api.request('GET', '/functions/v1/app/api/tasks?slot=morning', undefined, { actor: 'family_wang' })).status === 403);
  ok('volunteer 被拒绝读取家属户列表', (await api.request('GET', '/functions/v1/app/api/family-households', undefined, { actor: 'zheng' })).status === 403);

  const list = await api.request('GET', '/functions/v1/app/api/family-households', undefined, { actor: 'family_wang' });
  ok(
    'family 只列出已绑定户',
    list.status === 200 && list.body.items.length === 1 && list.body.items[0].id === HOUSEHOLDS.liu,
    list.body,
  );
  ok(
    'family 读取己户详情 200',
    (await api.request('GET', `/functions/v1/app/api/family?household=${HOUSEHOLDS.liu}`, undefined, { actor: 'family_wang' })).status === 200,
  );
  ok(
    'family 跨户详情 403',
    (await api.request('GET', `/functions/v1/app/api/family?household=${HOUSEHOLDS.wang}`, undefined, { actor: 'family_wang' })).status === 403,
  );
  ok(
    'admin 可读取任意家属详情',
    (await api.request('GET', `/functions/v1/app/api/family?household=${HOUSEHOLDS.wang}`, undefined, { actor: 'admin' })).status === 200,
  );
  ok(
    'family 打卡 403',
    (await api.request('POST', '/functions/v1/app/api/checkin', {
      household_id: HOUSEHOLDS.liu, date: TODAY, slot: 'evening', outcome: 'normal',
    }, { actor: 'family_wang' })).status === 403,
  );
  ok('family 待办 403', (await api.request('GET', '/functions/v1/app/api/todos', undefined, { actor: 'family_wang' })).status === 403);
  ok('volunteer 待办 403', (await api.request('GET', '/functions/v1/app/api/todos', undefined, { actor: 'zheng' })).status === 403);
  ok(
    'volunteer 人工结案 403',
    (await api.request('POST', '/functions/v1/app/api/escalations/00000000-0000-4000-8000-000000000000/resolve', {
      resolution: 'done',
    }, { actor: 'zheng' })).status === 403,
  );

  ok(
    'volunteer 未分配户打卡 403',
    (await api.request('POST', '/functions/v1/app/api/checkin', {
      household_id: HOUSEHOLDS.chen, date: TODAY, slot: 'evening', outcome: 'normal',
    }, { actor: 'zheng' })).status === 403,
  );
  const forged = await api.request('POST', '/functions/v1/app/api/checkin', {
    household_id: HOUSEHOLDS.chen,
    date: TODAY,
    slot: 'evening',
    outcome: 'normal',
    role: 'admin',
    person_id: ACTORS.admin,
    volunteer_id: ACTORS.admin,
    household_ids: null,
  }, { actor: 'zheng' });
  ok('客户端伪造 role/person_id 无效', forged.status === 403, forged);

  const byZheng = await api.request('POST', '/functions/v1/app/api/checkin', {
    household_id: HOUSEHOLDS.liu, date: TODAY, slot: 'evening', outcome: 'normal',
  }, { actor: 'zheng' });
  ok(
    'B 角打卡记录真实操作者而非 A 角',
    byZheng.status === 200 && byZheng.body.patrol.volunteer_id === VOLUNTEERS.zheng,
    byZheng.body,
  );
  const byWu = await api.request('POST', '/functions/v1/app/api/checkin', {
    household_id: HOUSEHOLDS.wang, date: TODAY, slot: 'evening', outcome: 'normal',
  }, { actor: 'wu' });
  ok(
    '合法 B 角打卡记录吴建国',
    byWu.status === 200 && byWu.body.patrol.volunteer_id === VOLUNTEERS.wu,
    byWu.body,
  );

  const info = await api.request('GET', '/functions/v1/app/api/me', undefined, { actor: 'zheng' });
  ok('me 返回本人角色', info.body?.role === 'volunteer' && info.body.person_id === VOLUNTEERS.zheng, info.body);
  ok('admin todos 可见待办', (await api.request('GET', '/functions/v1/app/api/todos', undefined, { actor: 'admin' })).body.items.length === 2);

  const emptyLinks = buildSeed(NOW);
  emptyLinks.family_links = [];
  const noFamily = fixture({ db: memoryDb(emptyLinks), now: () => NOW });
  const emptyList = await noFamily.request('GET', '/functions/v1/app/api/family-households', undefined, { actor: 'family_wang' });
  ok('无绑定家属返回空列表而非全社区', emptyList.status === 200 && emptyList.body.items.length === 0, emptyList.body);
  ok(
    '无绑定家属访问任意户 403',
    (await noFamily.request('GET', `/functions/v1/app/api/family?household=${HOUSEHOLDS.wang}`, undefined, { actor: 'family_wang' })).status === 403,
  );

  const denied = fixture({
    db: memoryDb(buildSeed(NOW)),
    now: () => NOW,
    resolver: createPlatformActorResolver({
      db: memoryDb(buildSeed(NOW)),
      requireUser: () => ({ id: 'local-admin' }),
      BackendError,
      ingressVerified: false,
    }),
  });
  const ingress = await denied.request('GET', '/functions/v1/app/api/board');
  ok('未验证 Gateway ingress 时 fail closed', ingress.status === 503 && ingress.body.error === 'ingress_unverified', ingress);

  const platformDb = memoryDb(buildSeed(NOW));
  const platform = fixture({
    db: platformDb,
    now: () => NOW,
    resolver: createPlatformActorResolver({
      db: platformDb,
      requireUser: () => ({ id: 'local-admin' }),
      BackendError,
      ingressVerified: true,
    }),
  });
  ok(
    '验证 ingress 后平台身份映射 admin',
    (await platform.request('GET', '/functions/v1/app/api/board')).status === 200,
  );
  const forgedHeader = await fixture({
    db: memoryDb(buildSeed(NOW)),
    now: () => NOW,
    resolver: createPlatformActorResolver({
      db: platformDb,
      requireUser: () => ({ id: 'local-family_wang' }),
      BackendError,
      ingressVerified: true,
    }),
  }).request('GET', '/functions/v1/app/api/board', undefined, {
    headers: { 'x-qoder-user-context': 'forged-admin' },
  });
  ok('生产解析器忽略伪造身份头', forgedHeader.status === 403, forgedHeader);

  const missing = fixture({
    db: memoryDb(buildSeed(NOW)),
    now: () => NOW,
    resolver: createPlatformActorResolver({
      db: platformDb,
      requireUser: () => ({ id: 'unknown-user' }),
      BackendError,
      ingressVerified: true,
    }),
  });
  const missingResult = await missing.request('GET', '/functions/v1/app/api/me');
  ok('无应用映射时 403 而非匿名放行', missingResult.status === 403 && missingResult.body.error === 'identity_not_provisioned', missingResult);

  const noLogin = fixture({
    db: memoryDb(buildSeed(NOW)),
    now: () => NOW,
    resolver: createPlatformActorResolver({
      db: platformDb,
      requireUser: () => {
        throw Object.assign(new Error('login_required'), { code: 'login_required' });
      },
      BackendError,
      ingressVerified: true,
    }),
  });
  ok('平台未登录映射 401', (await noLogin.request('GET', '/functions/v1/app/api/me')).status === 401);

  return suite.finish();
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await run();
  if (process.exitCode) process.exit(process.exitCode);
}
