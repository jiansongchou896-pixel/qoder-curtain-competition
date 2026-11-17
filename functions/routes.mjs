// 窗帘之约 Function 业务路由。
// 所有数据读写只发生在这里，前端只访问同源 /functions/v1/app/api/...，
// 数据库凭证由平台注入 Function 运行时，不经过浏览器。
// db / BackendError 通过参数注入：线上用平台 SDK，本地用无凭证内存 fixture，同一套路由。

// 平台 SDK 严格校验 select 列名列表：逗号后带空格会被判 database_invalid_operation。
const COLUMNS = {
  households:
    'id,elder_name,building,unit,room,window_note,open_time,close_time,state,consent_state,pause_reason,created_at',
  people: 'id,display_name,role,phone,created_at',
  assignments: 'id,household_id,person_id,angle,created_at',
  patrols:
    'id,household_id,volunteer_id,patrol_date,slot,outcome,note,checked_at,created_at',
  escalations: 'id,patrol_id,household_id,tier,action,state,note,created_at',
};

const OUTCOMES = ['normal', 'unclear', 'unmet'];
const SLOTS = ['morning', 'evening'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function application({ db, BackendError }) {
  const fail = (code, status) => {
    throw new BackendError(code, status);
  };

  const rows = result => {
    if (result?.error) {
      fail(result.error.code || 'db_error', result.error.status || 502);
    }
    return result?.data ?? [];
  };

  // 演示数据集很小，整表读取后在内存里关联，避免依赖未验证的过滤器语法。
  async function readAll(table) {
    return rows(await db.from(table).select(COLUMNS[table]).limit(1000));
  }

  async function dataset() {
    const [households, people, assignments, patrols, escalations] =
      await Promise.all([
        readAll('households'),
        readAll('people'),
        readAll('assignments'),
        readAll('patrols'),
        readAll('escalations'),
      ]);
    const byId = new Map(people.map(person => [person.id, person]));
    const volunteerOf = (householdId, angle) =>
      byId.get(
        assignments.find(
          item =>
            item.household_id === householdId && item.angle === angle,
        )?.person_id,
      ) || null;
    return { households, people, assignments, patrols, escalations, byId, volunteerOf };
  }

  const placeOf = household =>
    `${household.building}栋${household.unit}单元${household.room}`;

  function todayPatrols(patrols, date) {
    const index = new Map();
    for (const patrol of patrols) {
      if (patrol.patrol_date !== date) continue;
      index.set(`${patrol.household_id}|${patrol.slot}`, patrol);
    }
    return index;
  }

  function counts(households) {
    const result = { green: 0, yellow: 0, orange: 0, red: 0, grey: 0 };
    for (const household of households) {
      if (result[household.state] !== undefined) result[household.state] += 1;
    }
    return result;
  }

  async function board(date) {
    const { households, patrols, escalations, volunteerOf } = await dataset();
    const index = todayPatrols(patrols, date);
    return {
      date,
      generated_at: new Date().toISOString(),
      total: households.length,
      counts: counts(households),
      open_escalations: escalations.filter(item => item.state === 'todo').length,
      households: households
        .slice()
        .sort((a, b) => placeOf(a).localeCompare(placeOf(b)))
        .map(household => ({
          ...household,
          place: placeOf(household),
          volunteer_a: volunteerOf(household.id, 'A')?.display_name ?? null,
          volunteer_b: volunteerOf(household.id, 'B')?.display_name ?? null,
          morning: index.get(`${household.id}|morning`)?.outcome ?? null,
          evening: index.get(`${household.id}|evening`)?.outcome ?? null,
        })),
    };
  }

  async function tasks(date, slot) {
    const { households, patrols, volunteerOf } = await dataset();
    const index = todayPatrols(patrols, date);
    return {
      date,
      slot,
      items: households
        .filter(household => household.consent_state === 'active')
        .map(household => {
          const patrol = index.get(`${household.id}|${slot}`) || null;
          const volunteer =
            volunteerOf(household.id, 'A') || volunteerOf(household.id, 'B');
          return {
            household_id: household.id,
            elder_name: household.elder_name,
            place: placeOf(household),
            window_note: household.window_note,
            agreed_time:
              slot === 'morning' ? household.open_time : household.close_time,
            state: household.state,
            volunteer: volunteer?.display_name ?? null,
            patrol_id: patrol?.id ?? null,
            outcome: patrol?.outcome ?? null,
            checked_at: patrol?.checked_at ?? null,
          };
        })
        .sort((a, b) => a.agreed_time.localeCompare(b.agreed_time)),
    };
  }

  async function family(householdId) {
    const { households, patrols, escalations, volunteerOf } = await dataset();
    const household = households.find(item => item.id === householdId);
    if (!household) fail('not_found', 404);
    return {
      household: {
        ...household,
        place: placeOf(household),
        volunteer_a: volunteerOf(household.id, 'A')?.display_name ?? null,
      },
      patrols: patrols
        .filter(item => item.household_id === householdId)
        .sort(
          (a, b) =>
            b.patrol_date.localeCompare(a.patrol_date) ||
            (b.slot === 'evening' ? 1 : 0) - (a.slot === 'evening' ? 1 : 0),
        )
        .slice(0, 14),
      escalations: escalations
        .filter(item => item.household_id === householdId)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, 14),
    };
  }

  async function checkin(body) {
    const { households, patrols, volunteerOf } = await dataset();
    const household = households.find(item => item.id === body.household_id);
    if (!household) fail('not_found', 404);
    if (household.consent_state !== 'active') fail('paused', 409);

    const volunteer =
      volunteerOf(household.id, 'A') || volunteerOf(household.id, 'B');
    if (!volunteer) fail('no_volunteer', 409);

    const existing = patrols.find(
      item =>
        item.household_id === household.id &&
        item.patrol_date === body.date &&
        item.slot === body.slot,
    );
    const checked_at = new Date().toISOString();

    if (existing) {
      const updated = rows(
        await db
          .from('patrols')
          .update({ outcome: body.outcome, note: body.note, checked_at })
          .eq('id', existing.id)
          .select(COLUMNS.patrols),
      );
      if (!updated.length) fail('write_conflict', 409);
      return { patrol: updated[0], created: false };
    }

    // 写入与回读用两种已被线上验证的链式形状，不依赖 insert 返回行。
    const id = crypto.randomUUID();
    rows(
      await db.from('patrols').insert({
        id,
        household_id: household.id,
        volunteer_id: volunteer.id,
        patrol_date: body.date,
        slot: body.slot,
        outcome: body.outcome,
        note: body.note,
        checked_at,
        created_at: checked_at,
      }),
    );
    const inserted = rows(
      await db.from('patrols').select(COLUMNS.patrols).eq('id', id).limit(1),
    );
    if (!inserted.length) fail('write_failed', 502);
    return { patrol: inserted[0], created: true };
  }

  async function readInput(request) {
    if (!request.headers.get('content-type')?.startsWith('application/json')) {
      fail('invalid_input', 400);
    }
    let body;
    try {
      body = await request.json();
    } catch {
      fail('invalid_input', 400);
    }
    const text = value => (typeof value === 'string' ? value.trim() : '');
    const date = text(body?.date);
    const slot = text(body?.slot);
    const outcome = text(body?.outcome);
    const householdId = text(body?.household_id);
    if (!UUID_RE.test(householdId)) fail('invalid_input', 400);
    if (!DATE_RE.test(date)) fail('invalid_input', 400);
    if (!SLOTS.includes(slot)) fail('invalid_input', 400);
    if (!OUTCOMES.includes(outcome)) fail('invalid_input', 400);
    const note = text(body?.note);
    if (note.length > 200) fail('invalid_input', 400);
    return { household_id: householdId, date, slot, outcome, note: note || null };
  }

  return async ctx => {
    const request = ctx.request;
    const pathname = new URL(request.url).pathname;
    // 网关会保留后缀但把逻辑名 app 换成物理函数名；Provider 可能已剥掉 /functions/v1。
    const match = pathname.match(
      /^\/(?:functions\/v1\/)?(?:app|app-d[0-9a-f]{32})(\/.*)?$/,
    );
    if (!match) fail('not_found', 404);
    const path = match[1] || '/';
    const query = new URL(request.url).searchParams;
    const localDate =
      query.get('date') || new Date().toISOString().slice(0, 10);

    if (path === '/api/health' && request.method === 'GET') {
      return Response.json({ ok: true });
    }

    if (path === '/api/board' && request.method === 'GET') {
      return Response.json(await board(DATE_RE.test(localDate) ? localDate : new Date().toISOString().slice(0, 10)));
    }

    if (path === '/api/tasks' && request.method === 'GET') {
      const slot = query.get('slot') || 'morning';
      if (!SLOTS.includes(slot) || !DATE_RE.test(localDate)) {
        fail('invalid_input', 400);
      }
      return Response.json(await tasks(localDate, slot));
    }

    if (path === '/api/family' && request.method === 'GET') {
      const householdId = query.get('household') || '';
      if (!UUID_RE.test(householdId)) fail('invalid_input', 400);
      return Response.json(await family(householdId));
    }

    if (path === '/api/checkin' && request.method === 'POST') {
      return Response.json(await checkin(await readInput(request)));
    }

    fail('not_found', 404);
  };
}
