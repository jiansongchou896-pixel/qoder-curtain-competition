// 窗帘之约 Function 业务路由。
// 数据读写只发生在这里；前端只访问同源 /functions/v1/app/api/...。
// db / BackendError / resolveActor 由入口注入：线上用平台 SDK 与可信身份适配器，
// 本地用无凭证内存 fixture 与 dev actor 目录，同一套路由。

import {
  NODE_SPECS,
  OUTCOME_EVENTS,
  REVIEW_DUE_MINUTES,
  addMinutes,
  businessDate,
  canonicalPatrol,
  canonicalPatrolIndex,
  computeMetrics,
  countsOf,
  deriveState,
  escalationAttention,
  eventDueAt,
  eventProgress,
  isOpenEscalation,
  isOverdueEscalation,
  isRepeatEscalation,
  isValidDate,
  minutesFromHHMM,
  notificationStatus,
  observationRounds,
  shanghaiStamp,
  stableUuid,
  suggestedSlot,
} from './domain.mjs';

// 平台 SDK 严格校验 select 列名列表：逗号后不能带空格。
const COLUMNS = {
  households:
    'id,elder_name,building,unit,room,window_note,open_time,close_time,state,consent_state,pause_reason,consent_scope,consent_recorded_by,consent_recorded_at,contact_note,created_at',
  people: 'id,display_name,role,phone,created_at',
  assignments: 'id,household_id,person_id,angle,created_at',
  patrols:
    'id,household_id,volunteer_id,patrol_date,slot,outcome,note,checked_at,created_at',
  escalations:
    'id,patrol_id,household_id,tier,action,state,note,progress,owner_person_id,accepted_at,next_due_at,result,result_method,completed_at,transfer_to_person_id,transfer_at,transfer_receipt_at,next_follow_up_at,follow_up_owner_id,review_reason,review_method,second_person_id,second_person_at,repeat_anomaly,parent_event_id,created_at',
  consent_records:
    'id,household_id,authorized_person,method,scope,recorded_by,recorded_at,note',
  service_requests:
    'id,household_id,request_type,status,reason,proposed_open_time,proposed_close_time,requested_by,requested_role,requested_at,reviewed_by,reviewed_at,review_note,verification_method,resulting_consent_state',
  emergency_events:
    'id,household_id,initiated_by,facts,contacts,state,accepted_by,accepted_at,progress_note,follow_up_at,follow_up_owner_id,result,closed_at,created_at',
  event_actions:
    'id,escalation_id,action,actor_person_id,note,created_at',
};

const OUTCOMES = ['normal', 'unclear', 'unmet'];
const SLOTS = ['morning', 'evening'];
const RESOLUTIONS = ['done', 'failed'];
const ADMIN_ROLES = new Set(['admin', 'grid']);
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// 获准阅读的资料未确认分页方法。满界限必须失败，不能伪装完整。
const DEFAULT_MAX_ROWS = 1000;

export function application({
  db,
  BackendError,
  resolveActor,
  now = () => new Date(),
  limits = {},
}) {
  const fail = (code, status) => {
    throw new BackendError(code, status);
  };
  const rows = result => {
    if (result?.error) {
      fail(result.error.code || 'db_error', result.error.status || 502);
    }
    return result?.data ?? [];
  };

  const maxRows = Number.isInteger(limits.maxRows) && limits.maxRows > 0
    ? Math.min(limits.maxRows, DEFAULT_MAX_ROWS)
    : DEFAULT_MAX_ROWS;

  async function selectAll(table, { eq = [] } = {}) {
    const data = await selectRows(table, { eq, limit: maxRows });
    if (data.length >= maxRows) fail('result_too_large', 503);
    return data;
  }

  async function selectRows(
    table,
    { eq = [], order = 'id', ascending = true, limit = 1 } = {},
  ) {
    let query = db.from(table).select(COLUMNS[table]);
    for (const [column, value] of eq) query = query.eq(column, value);
    if (order) query = query.order(order, { ascending });
    query = query.limit(limit);
    return rows(await query);
  }

  const isAdmin = actor => ADMIN_ROLES.has(actor.role);
  const canSeeHousehold = (actor, householdId) =>
    actor.household_ids === null || actor.household_ids.includes(householdId);

  async function householdsFor(actor, active = false) {
    const eq = active ? [['consent_state', 'active']] : [];
    if (actor.household_ids === null) return selectAll('households', { eq });
    if (actor.household_ids.length >= maxRows) fail('result_too_large', 503);
    const lists = await Promise.all(actor.household_ids.map(id =>
      selectRows('households', { eq: [...eq, ['id', id]] }),
    ));
    return lists.flat();
  }

  function checkedPatrolIndex(patrols, date) {
    const index = canonicalPatrolIndex(patrols, date);
    if (index.size !== patrols.filter(row => row.patrol_date === date).length) {
      fail('legacy_duplicates_pending', 409);
    }
    return index;
  }

  async function patrolsFor(households, date) {
    const lists = await Promise.all(households.map(household => selectAll('patrols', {
      eq: [['household_id', household.id], ['patrol_date', date]],
    })));
    const patrols = lists.flat();
    checkedPatrolIndex(patrols, date);
    return patrols;
  }

  async function issuesFor(households, patrols) {
    const queries = households.flatMap(household => ['todo', 'failed'].map(state =>
      selectAll('escalations', { eq: [['household_id', household.id], ['state', state]] }),
    ));
    // 当日异常是否已经人工完成，必须按 patrol 关联；历史 done 不必整表读取。
    for (const patrol of patrols.filter(row => row.outcome !== 'normal')) {
      queries.push(selectAll('escalations', {
        eq: [['household_id', patrol.household_id], ['patrol_id', patrol.id], ['state', 'done']],
      }));
    }
    return (await Promise.all(queries)).flat();
  }

  async function directoryFor(households) {
    const assignments = (await Promise.all(households.map(h => selectAll('assignments', {
      eq: [['household_id', h.id]],
    })))).flat();
    const people = (await Promise.all([...new Set(assignments.map(a => a.person_id))].map(id =>
      selectRows('people', { eq: [['id', id]] }),
    ))).flat();
    return directory(people, assignments);
  }

  const placeOf = household =>
    `${household.building}栋${household.unit}单元${household.room}`;

  function directory(people, assignments) {
    const byId = new Map(people.map(person => [person.id, person]));
    const names = new Map();
    for (const assignment of assignments) {
      names.set(
        `${assignment.household_id}|${assignment.angle}`,
        byId.get(assignment.person_id)?.display_name ?? null,
      );
    }
    return (householdId, angle) => names.get(`${householdId}|${angle}`) ?? null;
  }

  function stateOf(household, date, patrols, escalations, current, emergencies = []) {
    return deriveState({ household, date, patrols, escalations, emergencies, now: current });
  }

  function eventView(item, current) {
    return {
      ...item,
      progress: eventProgress(item),
      overdue: isOverdueEscalation(item, current),
      repeat_anomaly: isRepeatEscalation(item),
      next_due_at: eventDueAt(item)?.toISOString() ?? null,
      notification_status: notificationStatus(item),
    };
  }

  function scopedEvents(householdId, escalations, current) {
    return escalations
      .filter(item => item.household_id === householdId)
      .map(item => eventView(item, current));
  }

  async function emergenciesFor(households) {
    const lists = await Promise.all(households.map(household =>
      selectAll('emergency_events', { eq: [['household_id', household.id]] }),
    ));
    return lists.flat();
  }

  async function requestsFor(households) {
    const lists = await Promise.all(households.map(household =>
      selectAll('service_requests', { eq: [['household_id', household.id]] }),
    ));
    return lists.flat();
  }

  function openEmergencies(householdId, emergencies) {
    return emergencies.filter(item =>
      item.household_id === householdId && item.state !== 'closed',
    );
  }

  async function assignmentsFor(households) {
    return (await Promise.all(households.map(household =>
      selectAll('assignments', { eq: [['household_id', household.id]] }),
    ))).flat();
  }

  async function teamFor(households) {
    const assignments = await assignmentsFor(households);
    const people = (await Promise.all([...new Set(assignments.map(item => item.person_id))]
      .map(id => selectRows('people', { eq: [['id', id]] })))).flat();
    const byId = new Map(people.map(person => [person.id, person]));
    return householdId => assignments
      .filter(item => item.household_id === householdId)
      .map(item => ({
        person_id: item.person_id,
        angle: item.angle,
        display_name: byId.get(item.person_id)?.display_name ?? null,
      }))
      .sort((left, right) => left.angle.localeCompare(right.angle));
  }

  async function logEventAction(escalationId, action, actor, note, current) {
    const id = await stableUuid(
      'event-action',
      `${escalationId}|${action}|${actor.person_id}|${current.toISOString()}`,
    );
    await db.from('event_actions').insert({
      id,
      escalation_id: escalationId,
      action,
      actor_person_id: actor.person_id,
      note: note || null,
      created_at: current.toISOString(),
    });
  }

  async function eventFor(id) {
    const rowsFound = await selectRows('escalations', { eq: [['id', id]], limit: 1 });
    if (!rowsFound.length) fail('not_found', 404);
    return rowsFound[0];
  }

  async function householdFor(id) {
    const rowsFound = await selectRows('households', { eq: [['id', id]], limit: 1 });
    if (!rowsFound.length) fail('not_found', 404);
    return rowsFound[0];
  }

  function requireHouseholdAccess(actor, household) {
    if (!canSeeHousehold(actor, household.id)) fail('forbidden', 403);
    if (actor.role === 'family') fail('forbidden', 403);
  }

  function requireActiveHousehold(household) {
    if (household.consent_state !== 'active') fail('paused', 409);
  }

  function auditNote(previous, addition) {
    return [previous, addition].filter(Boolean).join(' · ');
  }

  function openIssuesFor(householdId, escalations) {
    return escalations.filter(
      item => item.household_id === householdId && isOpenEscalation(item),
    ).length;
  }

  async function authenticate(ctx) {
    if (typeof resolveActor !== 'function') fail('identity_unavailable', 503);
    let actor;
    try {
      actor = await resolveActor(ctx);
    } catch (error) {
      if (error instanceof BackendError) throw error;
      if (error?.code === 'login_required') fail('login_required', 401);
      if (error?.code === 'invalid_user_context') fail('invalid_user_context', 403);
      fail('identity_unavailable', 503);
    }
    if (!actor || !UUID_RE.test(actor.person_id) || typeof actor.role !== 'string') {
      fail('identity_unavailable', 503);
    }
    if (!['volunteer', 'family', 'admin', 'grid'].includes(actor.role) ||
        (!isAdmin(actor) && actor.household_ids === null)) fail('identity_unavailable', 503);
    if (actor.household_ids !== null) {
      if (
        !Array.isArray(actor.household_ids) ||
        actor.household_ids.some(id => !UUID_RE.test(id))
      ) {
        fail('identity_unavailable', 503);
      }
      actor = {
        ...actor,
        household_ids: [...new Set(actor.household_ids)].sort(),
      };
    }
    return actor;
  }

  function queryDate(query) {
    const current = now();
    const today = businessDate(current);
    const raw = query.get('date');
    if (raw === null || raw === '') return today;
    if (!isValidDate(raw) || raw > today) fail('invalid_input', 400);
    return raw;
  }

  async function board(date, actor) {
    if (actor.role === 'family') fail('forbidden', 403);
    const current = now();
    const households = await householdsFor(actor);
    const patrols = await patrolsFor(households, date);
    const [escalations, nameOf, emergencies, teamOf] = await Promise.all([
      issuesFor(households, patrols), directoryFor(households),
      emergenciesFor(households), teamFor(households),
    ]);
    const allowed = new Set(households.map(household => household.id));
    const scopedEscalations = escalations.filter(item => allowed.has(item.household_id));
    const scopedEmergencies = emergencies.filter(item => allowed.has(item.household_id));
    const index = canonicalPatrolIndex(patrols, date);
    const states = new Map(households.map(household => [household.id,
      stateOf(household, date, patrols, scopedEscalations, current,
        openEmergencies(household.id, scopedEmergencies)),
    ]));

    return {
      date,
      generated_at: current.toISOString(),
      viewer: {
        person_id: actor.person_id,
        display_name: actor.display_name,
        role: actor.role,
      },
      total: households.length,
      counts: countsOf([...states.values()]),
      open_escalations: scopedEscalations.filter(isOpenEscalation).length,
      open_emergencies: scopedEmergencies.filter(item => item.state !== 'closed').length,
      demo_clock: current.toISOString(),
      households: households
        .slice()
        .sort((left, right) => placeOf(left).localeCompare(placeOf(right)))
        .map(household => {
          const open = scopedEscalations.filter(item =>
            item.household_id === household.id && isOpenEscalation(item),
          );
          const rounds = observationRounds({ household, date, patrols, now: current });
          return {
            ...household,
            state: states.get(household.id),
            service_state: household.consent_state,
            observation: rounds.map(round => ({
              slot: round.slot,
              state: round.state,
              due: round.due,
              missed: round.missed,
              late: round.late,
              cutoff: round.cutoff,
              outcome: round.outcome,
              checked_at: round.patrol?.checked_at ?? null,
            })),
            observation_state: rounds.some(round => round.due && round.state === 'missed')
              ? 'missed'
              : rounds.some(round => round.due && ['unmet', 'unclear'].includes(round.state))
                ? 'needs_confirmation'
                : rounds.some(round => round.due && round.outcome === 'normal')
                  ? 'achieved'
                  : rounds.every(round => !round.due)
                    ? 'not_started'
                    : 'pending',
            place: placeOf(household),
            volunteer_a: nameOf(household.id, 'A'),
            volunteer_b: nameOf(household.id, 'B'),
            team: teamOf(household.id),
            morning: index.get(`${household.id}|morning`)?.outcome ?? null,
            evening: index.get(`${household.id}|evening`)?.outcome ?? null,
            open_issues: open.length,
            overdue_issues: open.filter(item => isOverdueEscalation(item, current)).length,
            unverified_issues: open.filter(item => item.progress === 'unverified' ||
              item.result === 'unverified').length,
            emergency_open: openEmergencies(household.id, scopedEmergencies).length,
            next_due_at: [...open]
              .map(eventDueAt)
              .filter(Boolean)
              .sort((left, right) => left - right)[0]?.toISOString() ?? null,
            events: scopedEvents(household.id, scopedEscalations, current)
              .filter(item => isOpenEscalation(item))
              .slice(0, 20),
          };
        }),
    };
  }

  async function tasks(date, slot, actor) {
    if (actor.role === 'family') fail('forbidden', 403);
    const current = now();
    const households = await householdsFor(actor, true);
    const patrols = await patrolsFor(households, date);
    const [escalations, nameOf, emergencies, teamOf] = await Promise.all([
      issuesFor(households, patrols), directoryFor(households),
      emergenciesFor(households), teamFor(households),
    ]);
    const allowed = new Set(households.map(household => household.id));
    const scopedEscalations = escalations.filter(item => allowed.has(item.household_id));
    const scopedEmergencies = emergencies.filter(item => allowed.has(item.household_id));
    const index = canonicalPatrolIndex(patrols, date);

    return {
      date,
      slot,
      items: households
        .map(household => {
          const patrol = index.get(`${household.id}|${slot}`) || null;
          const volunteer =
            nameOf(household.id, 'A') || nameOf(household.id, 'B');
          const rounds = observationRounds({ household, date, patrols, now: current });
          return {
            household_id: household.id,
            elder_name: household.elder_name,
            place: placeOf(household),
            window_note: household.window_note,
            agreed_time:
              slot === 'morning' ? household.open_time : household.close_time,
            state: stateOf(household, date, patrols, scopedEscalations, current,
              openEmergencies(household.id, scopedEmergencies)),
            consent_state: household.consent_state,
            open_issues: openIssuesFor(household.id, scopedEscalations),
            volunteer,
            team: teamOf(household.id),
            patrol_id: patrol?.id ?? null,
            outcome: patrol?.outcome ?? null,
            checked_at: patrol?.checked_at ?? null,
            observation: rounds.find(round => round.slot === slot)?.state ?? 'pending',
            missed: rounds.find(round => round.slot === slot)?.missed ?? false,
            events: scopedEvents(household.id, scopedEscalations, current)
              .filter(item => isOpenEscalation(item)),
          };
        })
        .sort((left, right) => left.agreed_time.localeCompare(right.agreed_time)),
    };
  }

  async function familyHouseholds(actor) {
    if (actor.role === 'volunteer') fail('forbidden', 403);
    const current = now();
    const date = businessDate(current);
    const households = await householdsFor(actor);
    const [patrols, emergencies, requests] = await Promise.all([
      patrolsFor(households, date),
      emergenciesFor(households),
      requestsFor(households),
    ]);
    const escalations = await issuesFor(households, patrols);
    const allowed = new Set(households.map(household => household.id));
    const scopedEscalations = escalations.filter(item => allowed.has(item.household_id));
    const scopedEmergencies = emergencies.filter(item => allowed.has(item.household_id));
    return {
      business_date: date,
      items: households
        .slice()
        .sort((left, right) => placeOf(left).localeCompare(placeOf(right)))
        .map(household => ({
          id: household.id,
          elder_name: household.elder_name,
          place: placeOf(household),
          state: stateOf(household, date, patrols, scopedEscalations, current,
            openEmergencies(household.id, scopedEmergencies)),
          observation: observationRounds({ household, date, patrols, now: current })
            .map(round => ({ slot: round.slot, state: round.state, missed: round.missed,
              outcome: round.outcome, checked_at: round.patrol?.checked_at ?? null })),
          consent_state: household.consent_state,
          pause_reason: household.pause_reason,
          open_issues: openIssuesFor(household.id, scopedEscalations),
          emergency_open: openEmergencies(household.id, scopedEmergencies).length,
          pending_requests: requests.filter(item =>
            item.household_id === household.id && item.status === 'pending').length,
        })),
    };
  }

  async function family(householdId, actor) {
    if (actor.role === 'volunteer') fail('forbidden', 403);
    if (!canSeeHousehold(actor, householdId)) fail('forbidden', 403);
    const current = now();
    const date = businessDate(current);
    const householdRows = await selectRows('households', {
      eq: [['id', householdId]],
      limit: 1,
    });
    if (!householdRows.length) fail('not_found', 404);
    const household = householdRows[0];

    const [patrols, escalations, todayPatrols, nameOf, emergencies, requests] =
      await Promise.all([
        selectRows('patrols', {
          eq: [['household_id', householdId]],
          order: 'checked_at',
          ascending: false,
          limit: 14,
        }),
        selectRows('escalations', {
          eq: [['household_id', householdId]],
          order: 'created_at',
          ascending: false,
          limit: 14,
        }),
        patrolsFor([household], date),
        directoryFor([household]),
        emergenciesFor([household]),
        requestsFor([household]),
      ]);
    const allEscalations = await issuesFor([household], todayPatrols);

    return {
      household: {
        ...household,
        state: stateOf(household, date, todayPatrols, allEscalations, current,
          openEmergencies(household.id, emergencies)),
        service_state: household.consent_state,
        observation: observationRounds({ household, date, patrols: todayPatrols, now: current })
          .map(round => ({ slot: round.slot, state: round.state, missed: round.missed,
            outcome: round.outcome, checked_at: round.patrol?.checked_at ?? null })),
        place: placeOf(household),
        volunteer_a: nameOf(household.id, 'A'),
        open_issues: allEscalations.filter(isOpenEscalation).length,
        emergency_open: openEmergencies(household.id, emergencies).length,
      },
      patrols,
      escalations: escalations.map(item => eventView(item, current)),
      emergencies,
      service_requests: requests,
    };
  }

  async function summary(actor) {
    const current = now();
    const date = businessDate(current);
    const slot = suggestedSlot(current);
    const households = await householdsFor(actor);
    const [patrols, emergencies] = await Promise.all([
      patrolsFor(households, date),
      emergenciesFor(households),
    ]);
    const escalations = await issuesFor(households, patrols);
    const allowed = new Set(households.map(household => household.id));
    const scopedEscalations = escalations.filter(item => allowed.has(item.household_id));
    const scopedEmergencies = emergencies.filter(item => allowed.has(item.household_id));
    const index = canonicalPatrolIndex(patrols, date);
    const active = households.filter(household => household.consent_state === 'active');
    const states = active.map(household =>
      stateOf(household, date, patrols, scopedEscalations, current,
        openEmergencies(household.id, scopedEmergencies)),
    );
    return {
      role: actor.role,
      business_date: date,
      suggested_slot: slot,
      server_now: current.toISOString(),
      household_count: households.length,
      active_count: active.length,
      paused_count: households.filter(household => household.consent_state === 'paused').length,
      withdrawn_count: households.filter(household => household.consent_state === 'withdrawn').length,
      pending: active.filter(household => !index.has(`${household.id}|${slot}`)).length,
      attention: states.filter(state => ['orange', 'red'].includes(state)).length,
      open_escalations: scopedEscalations.filter(isOpenEscalation).length,
      open_emergencies: scopedEmergencies.filter(item => item.state !== 'closed').length,
      overdue: scopedEscalations.filter(item => isOverdueEscalation(item, current)).length,
      unverified: scopedEscalations.filter(item =>
        isOpenEscalation(item) && (item.progress === 'unverified' || item.result === 'unverified')).length,
      demo_mode: Boolean(actor.demo_mode),
      demo_instance: actor.demo_instance ?? null,
      demo_clock: current.toISOString(),
    };
  }

  async function me(actor) {
    const current = now();
    const householdCount =
      actor.household_ids === null
        ? (await selectAll('households')).length
        : actor.household_ids.length;
    return {
      person_id: actor.person_id,
      display_name: actor.display_name,
      role: actor.role,
      household_count: householdCount,
      business_date: businessDate(current),
      suggested_slot: suggestedSlot(current),
    };
  }

  async function todos(actor) {
    if (!isAdmin(actor)) fail('forbidden', 403);
    const households = await householdsFor(actor);
    const issues = await issuesFor(households, []);
    const byId = new Map(households.map(household => [household.id, household]));
    return {
      items: issues
        .sort((left, right) => right.created_at.localeCompare(left.created_at))
        .map(item => {
          const household = byId.get(item.household_id);
          return {
            ...item,
            place: household ? placeOf(household) : null,
            elder_name: household?.elder_name ?? null,
            consent_state: household?.consent_state ?? null,
            notification_status: notificationStatus(item),
          };
        }),
    };
  }

  async function resolveEscalation(id, body, actor) {
    if (!isAdmin(actor)) fail('forbidden', 403);
    if (!RESOLUTIONS.includes(body?.resolution)) fail('invalid_input', 400);
    const note = typeof body.note === 'string' ? body.note.trim() : '';
    if (note.length > 200) fail('invalid_input', 400);

    const current = now();
    const existing = await selectRows('escalations', {
      eq: [['id', id]],
      limit: 1,
    });
    if (!existing.length) fail('not_found', 404);
    const previous = existing[0];
    const household = (await selectRows('households', { eq: [['id', previous.household_id]] }))[0];
    if (!household) fail('not_found', 404);
    if (household.consent_state !== 'active') fail('paused', 409);
    if (previous.state !== 'todo' && !(previous.state === 'failed' && body.resolution === 'done')) {
      fail('already_resolved', 409);
    }

    const audit = [
      previous.note,
      note || null,
      `人工${body.resolution === 'done' ? '完成' : '失败'}：${actor.display_name}（${actor.person_id}，${actor.role}）`,
      shanghaiStamp(current),
    ]
      .filter(Boolean)
      .join(' · ');
    // 单行状态 CAS：并发人工处置只有一个能离开当前状态。
    const updated = rows(
      await db
        .from('escalations')
        .update({ state: body.resolution, note: audit })
        .eq('id', id)
        .eq('state', previous.state)
        .select(COLUMNS.escalations),
    );
    if (!updated.length) fail('already_resolved', 409);
    return {
      ...updated[0],
      notification_status: notificationStatus(updated[0]),
    };
  }

  async function checkin(input, actor) {
    if (actor.role === 'family') fail('forbidden', 403);
    const current = now();
    const today = businessDate(current);
    if (input.date !== today) fail('date_not_today', 409);

    const householdRows = await selectRows('households', {
      eq: [['id', input.household_id]],
      limit: 1,
    });
    if (!householdRows.length) fail('not_found', 404);
    const household = householdRows[0];
    if (!canSeeHousehold(actor, household.id)) fail('forbidden', 403);
    if (household.consent_state !== 'active') fail('paused', 409);

    const checked_at = current.toISOString();
    const candidates = await selectAll('patrols', {
      eq: [
        ['household_id', household.id],
        ['patrol_date', input.date],
        ['slot', input.slot],
      ],
    });
    if (candidates.length > 1) fail('legacy_duplicates_pending', 409);
    let patrol = canonicalPatrol(candidates);
    let created = false;
    const patch = {
      outcome: input.outcome,
      note: input.note,
      checked_at,
      volunteer_id: actor.person_id,
    };

    if (patrol) {
      const updated = rows(
        await db
          .from('patrols')
          .update(patch)
          .eq('id', patrol.id)
          .select(COLUMNS.patrols),
      );
      if (!updated.length) fail('write_conflict', 409);
      patrol = updated[0];
    } else {
      // 同一业务键在所有实例上派生出同一主键；并发时由数据库主键冲突收敛。
      const id = await stableUuid(
        'patrol',
        `${household.id}|${input.date}|${input.slot}`,
      );
      const insert = await db.from('patrols').insert({
        id,
        household_id: household.id,
        volunteer_id: actor.person_id,
        patrol_date: input.date,
        slot: input.slot,
        outcome: input.outcome,
        note: input.note,
        checked_at,
        created_at: checked_at,
      });
      if (insert?.error) {
        const found = await selectRows('patrols', { eq: [['id', id]], limit: 1 });
        if (!found.length) {
          fail(insert.error.code || 'write_failed', insert.error.status || 502);
        }
        const updated = rows(
          await db
            .from('patrols')
            .update(patch)
            .eq('id', id)
            .select(COLUMNS.patrols),
        );
        if (!updated.length) fail('write_conflict', 409);
        patrol = updated[0];
      } else {
        created = true;
        const inserted = rows(insert);
        patrol =
          inserted[0] ||
          (await selectRows('patrols', { eq: [['id', id]], limit: 1 }))[0];
        if (!patrol) fail('write_failed', 502);
      }
    }

    async function insertEvent(row) {
      const inserted = await db.from('escalations').insert(row);
      if (!inserted?.error) {
        const createdRow = inserted?.data?.[0];
        if (createdRow) return createdRow;
      }
      const again = await selectRows('escalations', {
        eq: [['id', row.id]],
        limit: 1,
      });
      if (again.length) return again[0];
      const all = await selectAll('escalations', {
        eq: [['patrol_id', row.patrol_id]],
      });
      const concurrent = all.find(
        item => item.action === row.action && isOpenEscalation(item),
      );
      if (concurrent) return concurrent;
      fail(inserted?.error?.code || 'write_failed', inserted?.error?.status || 502);
    }

    async function reopenEvent(previous, input, actor, current) {
      const history = [
        previous.note,
        `再次观察：${input.outcome} · 操作者 ${actor.person_id} · ${shanghaiStamp(current)}`,
      ]
        .filter(Boolean)
        .join(' · ');
      const reopened = rows(
        await db
          .from('escalations')
          .update({ state: 'todo', note: history })
          .eq('id', previous.id)
          .eq('state', 'done')
          .select(COLUMNS.escalations),
      );
      if (reopened.length) return reopened[0];
      // 另一个实例可能已把同一任务重开；收敛到当前未闭环行。
      const currentRows = await selectRows('escalations', {
        eq: [['id', previous.id]],
        limit: 1,
      });
      if (currentRows[0] && isOpenEscalation(currentRows[0])) return currentRows[0];
      fail('write_conflict', 409);
    }

    async function syncEvents() {
      const existingEvents = await selectAll('escalations', {
        eq: [['patrol_id', patrol.id]],
      });
      const reportMarker = input.report_id ? `观察单：${input.report_id}` : null;
      const events = [];
      const replayed = new Set();
      for (const spec of OUTCOME_EVENTS[input.outcome] ?? []) {
        const sameAction = existingEvents
          .filter(item => item.action === spec.action)
          .sort(
            (left, right) =>
              left.created_at.localeCompare(right.created_at) ||
              left.id.localeCompare(right.id),
          );
        if (reportMarker) {
          const replay = sameAction.find(item =>
            (item.note ?? '').includes(reportMarker),
          );
          if (replay) {
            // 同一观察单的重放：即使任务已结案也不重开、不重复建单。
            events.push(replay);
            replayed.add(spec.action);
            continue;
          }
        }
        const open = sameAction.find(isOpenEscalation);
        if (open) {
          // 同一动作已有未闭环任务：不同观察单也归并到同一条待办。
          events.push(open);
          continue;
        }
        const baseId = await stableUuid(
          'escalation',
          `${patrol.id}|${spec.action}`,
        );
        if (!input.report_id) {
          const previous = sameAction[sameAction.length - 1];
          if (previous) {
            // 无观察单的重复提交：结案后同一输入视为新观察，重开并追加历史。
            events.push(await reopenEvent(previous, input, actor, current));
            continue;
          }
          events.push(
            await insertEvent({
              id: baseId,
              patrol_id: patrol.id,
              household_id: household.id,
              tier: spec.tier,
              action: spec.action,
              state: 'todo',
              note: spec.note,
              created_at: checked_at,
            }),
          );
          continue;
        }
        // 新意图不把客户端 report_id 当任务主键：按历史代际派生同一新键，
        // 不同 report_id 的并发首报/再报会落到同一行，旧 done 行保持不动。
        const eventId = sameAction.length
          ? await stableUuid(
              'escalation',
              `${sameAction[sameAction.length - 1].id}|next`,
            )
          : baseId;
        events.push(
          await insertEvent({
            id: eventId,
            patrol_id: patrol.id,
            household_id: household.id,
            tier: spec.tier,
            action: spec.action,
            state: 'todo',
            note: `${spec.note} · ${reportMarker}`,
            created_at: checked_at,
          }),
        );
      }
      return { events, replayed };
    }

    let { events, replayed } = await syncEvents();
    const expectedActions = (OUTCOME_EVENTS[input.outcome] ?? []).map(
      spec => spec.action,
    );
    let verified = await selectAll('escalations', {
      eq: [['patrol_id', patrol.id]],
    });
    const needsOpen = () =>
      expectedActions.filter(action => !replayed.has(action));
    const missingOpen = () =>
      needsOpen().filter(
        action =>
          !verified.some(
            item => item.action === action && isOpenEscalation(item),
          ),
      );
    if (missingOpen().length) {
      // 并发人工结案可能刚好落在复用与校验之间：再协调一次，仍失败则安全拒绝。
      ({ events, replayed } = await syncEvents());
      verified = await selectAll('escalations', {
        eq: [['patrol_id', patrol.id]],
      });
      if (missingOpen().length) fail('risk_state_changed', 409);
    }

    const todayPatrols = await patrolsFor([household], input.date);
    const householdEscalations = await issuesFor([household], todayPatrols);
    return {
      patrol,
      created,
      state: stateOf(household, input.date, todayPatrols, householdEscalations, current),
      events: events.map(item => ({
        ...item,
        notification_status: notificationStatus(item),
      })),
    };
  }

  async function readJson(request, maxBytes = 8192) {
    if (!request.headers.get('content-type')?.startsWith('application/json')) {
      fail('invalid_input', 400);
    }
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      fail('payload_too_large', 413);
    }
    try {
      return JSON.parse(text);
    } catch {
      fail('invalid_input', 400);
    }
  }

  function readCheckinInput(body) {
    const text = value => (typeof value === 'string' ? value.trim() : '');
    const date = text(body?.date);
    const slot = text(body?.slot);
    const outcome = text(body?.outcome);
    const householdId = text(body?.household_id);
    if (!UUID_RE.test(householdId)) fail('invalid_input', 400);
    if (!isValidDate(date)) fail('invalid_input', 400);
    if (!SLOTS.includes(slot)) fail('invalid_input', 400);
    if (!OUTCOMES.includes(outcome)) fail('invalid_input', 400);
    const note = text(body?.note);
    if (note.length > 200) fail('invalid_input', 400);
    const reportId = text(body?.report_id);
    if (reportId && !UUID_RE.test(reportId)) fail('invalid_input', 400);
    // 客户端 role / person_id / volunteer_id / household_ids 一律忽略。
    return {
      household_id: householdId,
      date,
      slot,
      outcome,
      note: note || null,
      report_id: reportId || null,
    };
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

    if (path === '/api/health' && request.method === 'GET') {
      return Response.json({ ok: true });
    }

    const actor = await authenticate(ctx);
    const query = new URL(request.url).searchParams;

    if (path === '/api/me' && request.method === 'GET') {
      return Response.json(await me(actor));
    }

    if (path === '/api/summary' && request.method === 'GET') {
      return Response.json(await summary(actor));
    }

    if (path === '/api/board' && request.method === 'GET') {
      return Response.json(await board(queryDate(query), actor));
    }

    if (path === '/api/tasks' && request.method === 'GET') {
      const slot = query.get('slot') || suggestedSlot(now());
      if (!SLOTS.includes(slot)) fail('invalid_input', 400);
      const date = queryDate(query);
      return Response.json(await tasks(date, slot, actor));
    }

    if (path === '/api/family-households' && request.method === 'GET') {
      return Response.json(await familyHouseholds(actor));
    }

    if (path === '/api/family' && request.method === 'GET') {
      const householdId = query.get('household') || '';
      if (!UUID_RE.test(householdId)) fail('invalid_input', 400);
      return Response.json(await family(householdId, actor));
    }

    if (path === '/api/checkin' && request.method === 'POST') {
      const input = readCheckinInput(await readJson(request));
      return Response.json(await checkin(input, actor));
    }

    if (path === '/api/todos' && request.method === 'GET') {
      return Response.json(await todos(actor));
    }

    const resolveMatch = path.match(
      /^\/api\/escalations\/([0-9a-f-]{36})\/resolve$/,
    );
    if (resolveMatch && request.method === 'POST') {
      const body = await readJson(request, 4096);
      return Response.json(
        await resolveEscalation(resolveMatch[1], body, actor),
      );
    }

    fail('not_found', 404);
  };
}
