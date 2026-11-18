// 业务时间、三类状态、事件时限、确定性主键与可复算指标。
// 只依赖标准运行时（Intl / WebCrypto），不依赖平台 SDK 或生成式模型。

export const SHANGHAI_TZ = 'Asia/Shanghai';
export const GRACE_MINUTES = 15;
export const REVIEW_DUE_MINUTES = 5;
export const ESCALATION_NODES = [5, 15, 30];
export const SEVERE_TIER = 15;

const DATE_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: SHANGHAI_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const TIME_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: SHANGHAI_TZ,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const STAMP_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: SHANGHAI_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function partsOf(format, now) {
  const result = {};
  for (const part of format.formatToParts(now)) {
    if (part.type !== 'literal') result[part.type] = part.value;
  }
  return result;
}

export function businessDate(now = new Date()) {
  const parts = partsOf(DATE_FMT, now);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function businessMinutes(now = new Date()) {
  const parts = partsOf(TIME_FMT, now);
  return Number(parts.hour) * 60 + Number(parts.minute);
}

export function suggestedSlot(now = new Date()) {
  return businessMinutes(now) < 15 * 60 ? 'morning' : 'evening';
}

export function shanghaiStamp(now = new Date()) {
  const parts = partsOf(STAMP_FMT, now);
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}（上海）`;
}

export function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (year < 1970 || year > 9999) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function minutesFromHHMM(value) {
  if (typeof value !== 'string' || !/^\d{2}:\d{2}$/.test(value)) return null;
  const [hour, minute] = value.split(':').map(Number);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

export function addMinutes(value, minutes) {
  const date = value instanceof Date ? value : new Date(value);
  return new Date(date.getTime() + minutes * 60000);
}

export function asDate(value) {
  if (value instanceof Date) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function slotCutoff(household, date, slot) {
  const agreed = minutesFromHHMM(
    slot === 'morning' ? household?.open_time : household?.close_time,
  );
  if (agreed === null) return null;
  const cutoff = new Date(`${date}T00:00:00+08:00`);
  cutoff.setMinutes(agreed + GRACE_MINUTES);
  return cutoff;
}

// 与 UUIDv5 形状一致、对同一业务键稳定；用于共享数据库上的主键冲突收敛。
export async function stableUuid(namespace, value) {
  const bytes = new TextEncoder().encode(`${namespace}:${value}`);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  digest[6] = (digest[6] & 0x0f) | 0x50;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  const hex = Array.from(digest.slice(0, 16), byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function isOpenEscalation(item) {
  return item?.state === 'todo' || item?.state === 'failed';
}

export function eventDueAt(item) {
  if (item?.next_due_at) return asDate(item.next_due_at);
  if (item?.created_at) return addMinutes(item.created_at, REVIEW_DUE_MINUTES);
  return null;
}

export function isOverdueEscalation(item, now = new Date()) {
  if (!isOpenEscalation(item)) return false;
  // “逾期未接手”只在尚未接手时进入优先红色；接手后的未核实另行按跟进时间判断。
  if (item.accepted_at || item.owner_person_id) return false;
  const due = eventDueAt(item);
  return Boolean(due && due.getTime() <= now.getTime());
}

export function isRepeatEscalation(item) {
  return item?.repeat_anomaly === true ||
    item?.repeat_anomaly === 'true' ||
    item?.repeat_anomaly === 1;
}

export function eventProgress(item) {
  if (!item) return null;
  if (item.progress) return item.progress;
  if (!isOpenEscalation(item)) return 'completed';
  if (item.state === 'failed') return 'unverified';
  if (item.transfer_at && !item.transfer_receipt_at) return 'transferred';
  if (item.accepted_at || item.owner_person_id) return 'in_progress';
  return 'pending_accept';
}

// 普通事件优先级：紧急事件单独处理；逾期/失败/重复/未核实跟进为红，其余待确认为橙。
export function escalationAttention(item, now = new Date()) {
  if (!isOpenEscalation(item)) return 0;
  if (item.state === 'failed' || isRepeatEscalation(item)) return 3;
  if (isOverdueEscalation(item, now)) return 3;
  if (item.result === 'unverified' && item.next_follow_up_at) {
    return item.next_follow_up_at && new Date(item.next_follow_up_at) <= now ? 3 : 2;
  }
  return 2;
}

const SEVERE_ACTIONS = new Set([
  'b_angle_or_property',
  'admin_review',
  'advise_emergency',
]);

export function isSevereEscalation(item) {
  if (!isOpenEscalation(item)) return false;
  if (item.state === 'failed') return true;
  return SEVERE_ACTIONS.has(item.action) || Number(item.tier) >= SEVERE_TIER;
}

export function notificationStatus(item) {
  if (!item) return null;
  if (item.action === 'family_notice') {
    return item.state === 'done' ? 'manual_unverified' : 'not_sent';
  }
  if (item.action === 'family_call' || item.action === 'elder_call') {
    return item.state === 'done' ? 'manual_unverified' : 'not_sent';
  }
  return null;
}

export const OUTCOME_EVENTS = {
  unclear: [
    {
      action: 'manual_review',
      tier: 0,
      note: '无法观察，进入普通人工复核（未判定住户危险）',
    },
  ],
  unmet: [
    {
      action: 'manual_followup',
      tier: 0,
      note: '信号未达成，进入普通待确认与人工跟进',
    },
    {
      action: 'family_notice',
      tier: 5,
      note: '待人工联系家属说明观察事实（系统未发送）',
    },
  ],
};

export const NODE_SPECS = {
  unmet: {
    5: { action: 'review_overdue', tier: 5, note: '复核到期未核实，转管理员待办' },
    15: { action: 'b_angle_or_property', tier: 15, note: '请 B 角或物业协助现场核实' },
    30: { action: 'admin_review', tier: 30, note: '管理员接手并记录下一步' },
  },
  unclear: {
    5: { action: 'review_overdue', tier: 5, note: '观察受阻复核到期，转管理员待办' },
    15: { action: 'second_person_review', tier: 15, note: '安排第二名志愿者非照片复看' },
    30: { action: 'admin_review', tier: 30, note: '管理员接手并协商调整约定' },
  },
};

export function compareCanonical(left, right) {
  const byTime = String(left?.created_at ?? '').localeCompare(String(right?.created_at ?? ''));
  if (byTime !== 0) return byTime;
  return String(left?.id ?? '').localeCompare(String(right?.id ?? ''));
}

export function canonicalPatrol(candidates) {
  if (!candidates?.length) return null;
  return candidates.slice().sort(compareCanonical)[0];
}

export function canonicalPatrolIndex(patrols, date) {
  const index = new Map();
  for (const patrol of patrols) {
    if (patrol.patrol_date !== date) continue;
    const key = `${patrol.household_id}|${patrol.slot}`;
    const current = index.get(key);
    if (!current || compareCanonical(patrol, current) < 0) index.set(key, patrol);
  }
  return index;
}

function slotDue(household, date, slot, today, now) {
  if (date < today) return true;
  if (date > today) return false;
  const cutoff = slotCutoff(household, date, slot);
  if (!cutoff) return false;
  return now.getTime() > cutoff.getTime();
}

// 轮次事实：待观察、已达成、信号未达成、无法观察、漏巡（迟到补巡与结果并存）。
export function observationRounds({ household, date, patrols, now = new Date() }) {
  const today = businessDate(now);
  const index = canonicalPatrolIndex(patrols, date);
  return ['morning', 'evening'].map(slot => {
    const due = slotDue(household, date, slot, today, now);
    const cutoff = slotCutoff(household, date, slot);
    const patrol = index.get(`${household.id}|${slot}`) ?? null;
    const checked = patrol?.checked_at ? asDate(patrol.checked_at) : null;
    const late = Boolean(due && cutoff && checked && checked.getTime() > cutoff.getTime());
    let state = 'pending';
    if (!due) state = patrol ? 'observed' : 'not_started';
    else if (!patrol) state = 'missed';
    else if (patrol.outcome === 'normal') state = late ? 'late_observed' : 'achieved';
    else if (patrol.outcome === 'unclear') state = 'unclear';
    else if (patrol.outcome === 'unmet') state = 'unmet';
    return {
      slot,
      due,
      cutoff: cutoff?.toISOString() ?? null,
      patrol,
      outcome: patrol?.outcome ?? null,
      state,
      missed: state === 'missed' || late,
      late,
      pending: !due && !patrol,
    };
  });
}

// 五态颜色加“待观察”蓝色。文字由前端随状态一起展示，颜色不单独承载健康结论。
export function deriveState({
  household,
  date,
  patrols,
  escalations,
  emergencies = [],
  now = new Date(),
}) {
  if (!household) return 'grey';
  const householdIssues = escalations.filter(item => item.household_id === household.id);
  if (emergencies.some(item => item.state !== 'closed')) return 'red';
  if (household.consent_state !== 'active') return 'grey';

  const open = householdIssues.filter(isOpenEscalation);
  let rank = open.reduce(
    (value, item) => Math.max(value, escalationAttention(item, now)),
    0,
  );
  if (open.some(item => item.result === 'unverified' && item.next_follow_up_at &&
    new Date(item.next_follow_up_at) <= now)) rank = 3;
  const raise = value => {
    if (value > rank) rank = value;
  };

  for (const slot of ['morning', 'evening']) {
    if (minutesFromHHMM(slot === 'morning' ? household.open_time : household.close_time) === null) {
      raise(2); // 无效约定不能被解释成已达成。
    }
  }

  const rounds = observationRounds({ household, date, patrols, now });
  const dueRounds = rounds.filter(round => round.due);
  if (dueRounds.some(round => round.state === 'missed' || round.late)) raise(1);
  if (dueRounds.some(round => round.state === 'unmet' || round.state === 'unclear')) {
    raise(2);
  }

  if (!dueRounds.length) {
    const observed = rounds.filter(round => round.outcome);
    if (!observed.length) return 'blue';
    // 轮次尚未开始却已有记录：只展示事实，不推导成已完成。
    return observed.some(round => round.outcome !== 'normal') ? 'orange' : 'blue';
  }

  if (rank === 0 && dueRounds.every(round => round.outcome === 'normal' && !round.late)) {
    return 'green';
  }
  return ['blue', 'yellow', 'orange', 'red'][rank || 0];
}

export function countsOf(states) {
  const result = { blue: 0, green: 0, yellow: 0, orange: 0, red: 0, grey: 0 };
  for (const state of states) {
    if (result[state] !== undefined) result[state] += 1;
  }
  return result;
}

export function eventResultLabel(result) {
  return {
    contact_confirmed: '联系确认',
    signal_verified: '信号/观察原因已核实',
    referred: '交由其他体系持续处理',
    unverified: '仍未核实',
  }[result] ?? null;
}

export function median(values) {
  const clean = values.filter(value => Number.isFinite(value)).sort((a, b) => a - b);
  if (!clean.length) return null;
  const middle = Math.floor(clean.length / 2);
  return clean.length % 2 ? clean[middle] : (clean[middle - 1] + clean[middle]) / 2;
}

function ms(value) {
  const date = asDate(value);
  return date ? date.getTime() : null;
}

function duration(start, end) {
  const left = ms(start);
  const right = ms(end);
  if (left === null || right === null || right < left) return null;
  return (right - left) / 60000;
}

function sampleStats(values) {
  const clean = values.filter(value => Number.isFinite(value));
  if (!clean.length) {
    return { sample_size: 0, median_minutes: null, min_minutes: null, max_minutes: null };
  }
  return {
    sample_size: clean.length,
    median_minutes: median(clean),
    min_minutes: Math.min(...clean),
    max_minutes: Math.max(...clean),
  };
}

// 指标：只根据持久时间戳计算；空样本为 null，不把缺数据估成 0。
export function computeMetrics({
  households,
  patrols,
  escalations,
  emergencies = [],
  date,
  now = new Date(),
}) {
  const active = households.filter(household => household.consent_state === 'active');
  let dueRounds = 0;
  let missedRounds = 0;
  for (const household of active) {
    for (const round of observationRounds({ household, date, patrols, now })) {
      if (!round.due) continue;
      dueRounds += 1;
      if (round.state === 'missed' || round.late) missedRounds += 1;
    }
  }

  const ordinary = escalations.filter(item => item.action !== 'emergency');
  const reviewDue = ordinary.filter(item => {
    const due = eventDueAt(item);
    return due && due.getTime() <= now.getTime();
  });
  const unresolvedAtDue = reviewDue.filter(item => {
    if (!isOpenEscalation(item)) return false;
    if (item.result === 'contact_confirmed' || item.result === 'signal_verified') return false;
    return true;
  });

  const acceptDurations = ordinary
    .map(item => duration(item.created_at, item.accepted_at))
    .filter(value => value !== null);
  const confirmDurations = ordinary
    .filter(item => ['contact_confirmed', 'signal_verified'].includes(item.result))
    .map(item => duration(item.created_at, item.completed_at))
    .filter(value => value !== null);
  const unaccepted = ordinary.filter(item => !item.accepted_at && isOpenEscalation(item)).length;
  const unconfirmed = ordinary.filter(item =>
    isOpenEscalation(item) ||
    (item.result && item.result !== 'contact_confirmed' && item.result !== 'signal_verified'),
  ).length;

  const distribution = {};
  for (const item of ordinary) {
    if (!item.result) continue;
    distribution[item.result] = (distribution[item.result] ?? 0) + 1;
  }

  const byHousehold = active.map(household => {
    const patrolDurations = patrols
      .filter(item => item.household_id === household.id && item.patrol_date === date)
      .map(item => {
        const round = observationRounds({ household, date, patrols, now })
          .find(candidate => candidate.slot === item.slot);
        const checked = ms(item.checked_at);
        return round?.cutoff && checked !== null ? (checked - Date.parse(round.cutoff)) / 60000 : null;
      })
      .filter(value => value !== null && value >= 0);
    const handled = ordinary.filter(item => item.household_id === household.id && item.accepted_at);
    const handlingDurations = handled
      .map(item => duration(item.accepted_at, item.completed_at ?? now))
      .filter(value => value !== null);
    return {
      household_id: household.id,
      patrol_count: patrols.filter(item => item.household_id === household.id && item.patrol_date === date).length,
      patrol_duration_sample: patrolDurations.length,
      patrol_duration_median: median(patrolDurations),
      handling_count: handled.length,
      handling_duration_sample: handlingDurations.length,
      handling_duration_median: median(handlingDurations),
    };
  });

  return {
    date,
    generated_at: now.toISOString(),
    simulated: true,
    missed_patrols: {
      denominator_due_rounds: dueRounds,
      numerator_missed_rounds: missedRounds,
      ratio: dueRounds ? missedRounds / dueRounds : null,
      note: '迟补巡仍计入漏巡；补巡结果单独保留。',
    },
    review_timeout: {
      denominator_due_events: reviewDue.length,
      numerator_unresolved_at_due: unresolvedAtDue.length,
      ratio: reviewDue.length ? unresolvedAtDue.length / reviewDue.length : null,
    },
    first_accept: {
      ...sampleStats(acceptDurations),
      unaccepted_open_events: unaccepted,
    },
    confirm_time: {
      ...sampleStats(confirmDurations),
      unfinished_events: unconfirmed,
    },
    result_distribution: distribution,
    emergency_count: emergencies.filter(item => item.state !== 'closed').length,
    volunteer_burden: {
      households: byHousehold,
      note: '只统计有明确时间戳的记录；缺失或倒置时间不估算。',
    },
  };
}
