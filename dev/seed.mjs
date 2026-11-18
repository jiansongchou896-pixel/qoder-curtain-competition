// 演示数据（全部为虚构样例，不含任何真实个人信息）。
// 同一份数据在本地 fixture 与云端 insert_database_rows 之间复用，日期按上海当天动态生成，
// 这样任何时候打开演示页都能看到「今日任务」。

const SHANGHAI = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const shanghaiDate = (base, offset = 0) => {
  const date = new Date(base.getTime());
  date.setUTCDate(date.getUTCDate() + offset);
  const parts = {};
  for (const part of SHANGHAI.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  return `${parts.year}-${parts.month}-${parts.day}`;
};

const at = (date, time) => `${date}T${time}:00+08:00`;

const VOLUNTEERS = {
  zheng: 'aaaaaaaa-0001-4000-8000-000000000001',
  wu: 'aaaaaaaa-0002-4000-8000-000000000002',
  sun: 'aaaaaaaa-0003-4000-8000-000000000003',
  he: 'aaaaaaaa-0004-4000-8000-000000000004',
};

const STAFF = {
  grid: 'bbbbbbbb-0001-4000-8000-000000000001',
  admin: 'bbbbbbbb-0002-4000-8000-000000000002',
};

const FAMILIES = {
  wangFang: 'cccccccc-0001-4000-8000-000000000001',
  liQiang: 'cccccccc-0002-4000-8000-000000000002',
};

// dev-only actor keys：fixture 映射到 app.identities，生产身份不由客户端提供。
const ACTORS = {
  zheng: VOLUNTEERS.zheng,
  wu: VOLUNTEERS.wu,
  sun: VOLUNTEERS.sun,
  he: VOLUNTEERS.he,
  grid: STAFF.grid,
  admin: STAFF.admin,
  family_wang: FAMILIES.wangFang,
  family_li: FAMILIES.liQiang,
};


const HOUSEHOLDS = {
  wang: '11111111-1111-4111-8111-111111111111',
  li: '22222222-2222-4222-8222-222222222222',
  chen: '33333333-3333-4333-8333-333333333333',
  zhao: '44444444-4444-4444-8444-444444444444',
  liu: '55555555-5555-4555-8555-555555555555',
  zhou: '66666666-6666-4666-8666-666666666666',
};

export function buildSeed(now = new Date()) {
  const today = shanghaiDate(now, 0);
  const yesterday = shanghaiDate(now, -1);
  const createdAt = `${yesterday}T06:00:00+08:00`;

  const households = [
    {
      id: HOUSEHOLDS.wang,
      elder_name: '王淑珍（样例）',
      building: '3', unit: '2', room: '501',
      window_note: '南向主卧，白色窗帘，阳台左侧第一扇',
      open_time: '07:30', close_time: '18:30',
      state: 'green', consent_state: 'active', pause_reason: null,
      consent_scope: '屋外窗帘信号观察、社区协作处置与家属事实查看',
      consent_recorded_by: STAFF.admin, consent_recorded_at: createdAt,
      contact_note: '虚构样例联系人，仅用于演示',
      created_at: createdAt,
    },
    {
      id: HOUSEHOLDS.li,
      elder_name: '李长庚（样例）',
      building: '3', unit: '2', room: '502',
      window_note: '南向次卧，蓝色窗帘',
      open_time: '07:00', close_time: '18:00',
      state: 'green', consent_state: 'active', pause_reason: null,
      consent_scope: '屋外窗帘信号观察、社区协作处置与家属事实查看',
      consent_recorded_by: STAFF.admin, consent_recorded_at: createdAt,
      contact_note: '虚构样例联系人，仅用于演示',
      created_at: createdAt,
    },
    {
      id: HOUSEHOLDS.chen,
      elder_name: '陈桂英（样例）',
      building: '5', unit: '1', room: '203',
      window_note: '东向客厅，绿色窗帘，有树遮挡',
      open_time: '07:30', close_time: '18:30',
      state: 'yellow', consent_state: 'active', pause_reason: null,
      created_at: createdAt,
    },
    {
      id: HOUSEHOLDS.zhao,
      elder_name: '赵德明（样例）',
      building: '5', unit: '1', room: '204',
      window_note: '东向卧室，米色窗帘',
      open_time: '08:00', close_time: '19:00',
      state: 'orange', consent_state: 'active', pause_reason: null,
      created_at: createdAt,
    },
    {
      id: HOUSEHOLDS.liu,
      elder_name: '刘秀兰（样例）',
      building: '7', unit: '3', room: '101',
      window_note: '南向客厅，红色窗帘，一楼需留意遮挡',
      open_time: '07:30', close_time: '18:30',
      state: 'red', consent_state: 'active', pause_reason: null,
      created_at: createdAt,
    },
    {
      id: HOUSEHOLDS.zhou,
      elder_name: '周文斌（样例）',
      building: '7', unit: '3', room: '102',
      window_note: '南向卧室，灰色窗帘',
      open_time: '07:30', close_time: '18:30',
      state: 'grey', consent_state: 'paused',
      pause_reason: '11 月起去女儿家住，暂停巡查，家属已确认',
      consent_scope: '屋外窗帘信号观察、社区协作处置与家属事实查看',
      consent_recorded_by: STAFF.admin, consent_recorded_at: createdAt,
      contact_note: '虚构样例联系人，仅用于演示',
      created_at: createdAt,
    },
  ];

  const people = [
    { id: VOLUNTEERS.zheng, display_name: '郑晓红（样例）', role: 'volunteer', phone: '000-0000-0001', created_at: createdAt },
    { id: VOLUNTEERS.wu, display_name: '吴建国（样例）', role: 'volunteer', phone: '000-0000-0002', created_at: createdAt },
    { id: VOLUNTEERS.sun, display_name: '孙桂兰（样例）', role: 'volunteer', phone: '000-0000-0003', created_at: createdAt },
    { id: VOLUNTEERS.he, display_name: '何明（样例）', role: 'volunteer', phone: '000-0000-0004', created_at: createdAt },
    { id: 'bbbbbbbb-0001-4000-8000-000000000001', display_name: '冯丽（样例·网格员）', role: 'grid', phone: '000-0000-0011', created_at: createdAt },
    { id: 'bbbbbbbb-0002-4000-8000-000000000002', display_name: '蔡敏（样例·社区管理员）', role: 'admin', phone: '000-0000-0012', created_at: createdAt },
    { id: 'cccccccc-0001-4000-8000-000000000001', display_name: '王芳（样例·家属）', role: 'family', phone: '000-0000-0021', created_at: createdAt },
    { id: 'cccccccc-0002-4000-8000-000000000002', display_name: '李强（样例·家属）', role: 'family', phone: '000-0000-0022', created_at: createdAt },
  ];

  const pair = (index, householdId, angle, personId) => ({
    id: `dddddddd-${String(index).padStart(4, '0')}-4000-8000-000000000000`,
    household_id: householdId,
    angle,
    person_id: personId,
    created_at: createdAt,
  });

  const assignments = [
    pair(1, HOUSEHOLDS.wang, 'A', VOLUNTEERS.zheng),
    pair(2, HOUSEHOLDS.wang, 'B', VOLUNTEERS.wu),
    pair(3, HOUSEHOLDS.li, 'A', VOLUNTEERS.zheng),
    pair(4, HOUSEHOLDS.li, 'B', VOLUNTEERS.sun),
    pair(5, HOUSEHOLDS.chen, 'A', VOLUNTEERS.sun),
    pair(6, HOUSEHOLDS.chen, 'B', VOLUNTEERS.he),
    pair(7, HOUSEHOLDS.zhao, 'A', VOLUNTEERS.he),
    pair(8, HOUSEHOLDS.zhao, 'B', VOLUNTEERS.wu),
    pair(9, HOUSEHOLDS.liu, 'A', VOLUNTEERS.wu),
    pair(10, HOUSEHOLDS.liu, 'B', VOLUNTEERS.zheng),
    pair(11, HOUSEHOLDS.zhou, 'A', VOLUNTEERS.he),
    pair(12, HOUSEHOLDS.zhou, 'B', VOLUNTEERS.sun),
  ];

  const patrol = (index, householdId, volunteerId, date, slot, outcome, time, note) => ({
    id: `eeeeeeee-${String(index).padStart(4, '0')}-4000-8000-000000000000`,
    household_id: householdId,
    volunteer_id: volunteerId,
    patrol_date: date,
    slot,
    outcome,
    note: note ?? null,
    checked_at: at(date, time),
    created_at: at(date, time),
  });

  const patrols = [
    patrol(1, HOUSEHOLDS.wang, VOLUNTEERS.zheng, yesterday, 'morning', 'normal', '07:22'),
    patrol(2, HOUSEHOLDS.wang, VOLUNTEERS.zheng, yesterday, 'evening', 'normal', '18:41'),
    patrol(3, HOUSEHOLDS.li, VOLUNTEERS.zheng, yesterday, 'morning', 'normal', '06:58'),
    patrol(4, HOUSEHOLDS.li, VOLUNTEERS.zheng, yesterday, 'evening', 'normal', '18:05'),
    patrol(5, HOUSEHOLDS.chen, VOLUNTEERS.sun, yesterday, 'morning', 'unclear', '07:40', '树影遮挡，二次确认后正常'),
    patrol(6, HOUSEHOLDS.chen, VOLUNTEERS.sun, yesterday, 'evening', 'normal', '18:33'),
    patrol(7, HOUSEHOLDS.zhao, VOLUNTEERS.he, yesterday, 'morning', 'normal', '08:12'),
    patrol(8, HOUSEHOLDS.zhao, VOLUNTEERS.he, yesterday, 'evening', 'normal', '19:02'),
    patrol(9, HOUSEHOLDS.liu, VOLUNTEERS.wu, yesterday, 'morning', 'normal', '07:35'),
    patrol(10, HOUSEHOLDS.liu, VOLUNTEERS.wu, yesterday, 'evening', 'unmet', '18:52', '窗帘未合，电话无人接'),
    patrol(11, HOUSEHOLDS.wang, VOLUNTEERS.zheng, today, 'morning', 'normal', '07:25'),
    patrol(12, HOUSEHOLDS.li, VOLUNTEERS.zheng, today, 'morning', 'normal', '07:02'),
    // 陈桂英（黄·漏巡）：今日早上无人打卡，所以停在 yellow。
    patrol(13, HOUSEHOLDS.zhao, VOLUNTEERS.he, today, 'morning', 'unclear', '08:18', '看不清是否拉开，待同楼顺路复看'),
    patrol(14, HOUSEHOLDS.liu, VOLUNTEERS.wu, today, 'morning', 'unmet', '07:48', '到点未拉开，已电话一次未接'),
  ];

  const escalation = (index, patrolId, householdId, tier, action, state, note, day, time) => ({
    id: `ffffffff-${String(index).padStart(4, '0')}-4000-8000-000000000000`,
    patrol_id: patrolId,
    household_id: householdId,
    tier,
    action,
    state,
    note: note ?? null,
    progress: state === 'done' ? 'completed' : 'pending_accept',
    owner_person_id: null,
    accepted_at: null,
    next_due_at: at(day, time),
    result: state === 'done' ? 'contact_confirmed' : null,
    result_method: state === 'done' ? 'phone' : null,
    completed_at: state === 'done' ? at(day, time) : null,
    transfer_to_person_id: null,
    transfer_at: null,
    transfer_receipt_at: null,
    next_follow_up_at: null,
    follow_up_owner_id: null,
    review_reason: null,
    review_method: null,
    second_person_id: null,
    second_person_at: null,
    repeat_anomaly: false,
    parent_event_id: null,
    created_at: at(day, time),
  });

  const escalations = [
    escalation(1, 'eeeeeeee-0013-4000-8000-000000000000', HOUSEHOLDS.zhao, 0, 'elder_call', 'done', '第 0 分钟：呼叫老人一次，未接通', today, '08:20'),
    escalation(2, 'eeeeeeee-0013-4000-8000-000000000000', HOUSEHOLDS.zhao, 5, 'family_call', 'todo', '第 5 分钟：提醒家属静默关注', today, '08:25'),
    escalation(3, 'eeeeeeee-0014-4000-8000-000000000000', HOUSEHOLDS.liu, 0, 'elder_call', 'done', '第 0 分钟：呼叫老人两次未接', today, '07:50'),
    escalation(4, 'eeeeeeee-0014-4000-8000-000000000000', HOUSEHOLDS.liu, 5, 'family_call', 'done', '第 5 分钟：家属王芳确认老人昨晚住院', today, '07:56'),
    escalation(5, 'eeeeeeee-0014-4000-8000-000000000000', HOUSEHOLDS.liu, 15, 'b_angle_or_property', 'todo', '第 15 分钟：B 角与物业上门确认门锁与屋内情况', today, '08:06'),
    escalation(6, 'eeeeeeee-0010-4000-8000-000000000000', HOUSEHOLDS.liu, 30, 'admin_review', 'done', '第 30 分钟：管理员结案，转医院陪护登记', yesterday, '19:25'),
  ];

  // 平台用户 -> 应用 person 的映射；生产需通过迁移建表后写入，本地仅内存演示。
  const identities = Object.entries(ACTORS).map(([key, personId]) => ({
    user_id: `local-${key}`,
    person_id: personId,
    created_at: createdAt,
  }));

  const familyLink = (index, householdId, personId) => ({
    id: `a1a1a1a1-${String(index).padStart(4, '0')}-4000-8000-000000000000`,
    household_id: householdId,
    person_id: personId,
    created_at: createdAt,
  });

  // 家属与户的归属；家属只能读取这里绑定的户。
  const family_links = [
    familyLink(1, HOUSEHOLDS.liu, FAMILIES.wangFang),
    familyLink(2, HOUSEHOLDS.wang, FAMILIES.liQiang),
  ];

  const consent_records = households.map((household, index) => ({
    id: `c0c0c0c0-${String(index + 1).padStart(4, '0')}-4000-8000-000000000000`,
    household_id: household.id,
    authorized_person: household.elder_name,
    method: '社区上门说明并记录（虚构演示）',
    scope: household.consent_scope,
    recorded_by: STAFF.admin,
    recorded_at: household.consent_recorded_at,
    note: '演示记录，不代表真实授权。',
  }));

  return {
    households,
    people,
    assignments,
    patrols,
    escalations,
    identities,
    family_links,
    consent_records,
    service_requests: [],
    emergency_events: [],
    event_actions: [],
  };
}

export const seed = buildSeed();
export { ACTORS, HOUSEHOLDS, VOLUNTEERS };
