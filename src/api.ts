// 同源业务 API。浏览器不接触数据库凭证，只调用 Function。
const BASE = "/functions/v1/app";

export type HouseState = "green" | "yellow" | "orange" | "red" | "grey";
export type Outcome = "normal" | "unclear" | "unmet";
export type Slot = "morning" | "evening";
export type ConsentState = "active" | "paused" | "withdrawn";
export type Role = "volunteer" | "grid" | "admin" | "family";
export type EscalationState = "todo" | "done" | "failed";
export type NotificationStatus = "not_sent" | "manual_unverified" | null;

export type Viewer = {
  person_id: string;
  display_name: string;
  role: Role;
};

export type BoardHousehold = {
  id: string;
  elder_name: string;
  place: string;
  window_note: string;
  open_time: string;
  close_time: string;
  state: HouseState;
  consent_state: ConsentState;
  pause_reason: string | null;
  volunteer_a: string | null;
  volunteer_b: string | null;
  morning: Outcome | null;
  evening: Outcome | null;
  open_issues: number;
};

export type Board = {
  date: string;
  generated_at: string;
  viewer: Viewer;
  total: number;
  counts: Record<HouseState, number>;
  open_escalations: number;
  households: BoardHousehold[];
};

export type TaskItem = {
  household_id: string;
  elder_name: string;
  place: string;
  window_note: string;
  agreed_time: string;
  state: HouseState;
  open_issues: number;
  volunteer: string | null;
  patrol_id: string | null;
  outcome: Outcome | null;
  checked_at: string | null;
};

export type Tasks = { date: string; slot: Slot; items: TaskItem[] };

export type Patrol = {
  id: string;
  household_id: string;
  volunteer_id: string;
  patrol_date: string;
  slot: Slot;
  outcome: Outcome;
  note: string | null;
  checked_at: string | null;
};

export type Escalation = {
  id: string;
  patrol_id: string;
  household_id: string;
  tier: number;
  action: string;
  state: EscalationState;
  note: string | null;
  created_at: string;
  notification_status?: NotificationStatus;
};

export type TodoItem = Escalation & {
  place: string | null;
  elder_name: string | null;
  notification_status: NotificationStatus;
  consent_state: ConsentState | null;
};

export type FamilyHousehold = {
  id: string;
  elder_name: string;
  place: string;
  state: HouseState;
  consent_state: ConsentState;
  pause_reason: string | null;
  open_issues: number;
};

export type FamilyHouseholds = {
  business_date: string;
  items: FamilyHousehold[];
};

export type Family = {
  household: BoardHousehold;
  patrols: Patrol[];
  escalations: Escalation[];
};

export type Me = {
  person_id: string;
  display_name: string;
  role: Role;
  household_count: number;
  business_date: string;
  suggested_slot: Slot;
};

export type Summary = {
  role: Role;
  business_date: string;
  suggested_slot: Slot;
  household_count: number;
  active_count: number;
  pending: number;
  attention: number;
  open_escalations: number;
};

export type CheckinResult = {
  patrol: Patrol;
  created: boolean;
  state: HouseState;
  events: Escalation[];
};

const ERROR_TEXT: Record<string, string> = {
  login_required: "需要登录后才能继续",
  invalid_user_context: "登录状态无效，请重新登录",
  forbidden: "当前账号无权访问这部分数据",
  role_not_provisioned: "账号尚未配置社区角色",
  identity_not_provisioned: "账号尚未绑定社区身份",
  identity_unavailable: "身份服务暂不可用",
  ingress_unverified: "站点入口尚未通过安全验证",
  paused: "该守护户已暂停巡看",
  date_not_today: "页面日期已过期，请刷新后重新记录",
  write_conflict: "记录发生冲突，请刷新后重试",
  risk_state_changed: "风险状态已变化，请刷新后重新确认",
  already_resolved: "该待办已被处理",
  not_found: "记录不存在",
  invalid_input: "请求参数无效",
  payload_too_large: "提交内容过大",
  result_too_large: "数据量超过安全上限，请联系管理员",
  legacy_duplicates_pending: "存在旧重复巡查记录，需社区管理员核对后才能继续",
  identity_scope_too_large: "账号授权范围超过安全上限，请联系管理员",
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(ERROR_TEXT[code] ?? code ?? `请求失败（${status}）`);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { accept: "application/json", ...init?.headers },
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => null);
    throw new ApiError(
      response.status,
      String(detail?.error ?? `http_${response.status}`),
    );
  }
  return (await response.json()) as T;
}

export const api = {
  me: () => request<Me>("/api/me"),
  summary: () => request<Summary>("/api/summary"),
  board: (date?: string) =>
    request<Board>(`/api/board${date ? `?date=${date}` : ""}`),
  tasks: (slot?: Slot, date?: string) => {
    const params = new URLSearchParams();
    if (slot) params.set("slot", slot);
    if (date) params.set("date", date);
    const query = params.toString();
    return request<Tasks>(`/api/tasks${query ? `?${query}` : ""}`);
  },
  familyHouseholds: () => request<FamilyHouseholds>("/api/family-households"),
  family: (householdId: string) =>
    request<Family>(`/api/family?household=${householdId}`),
  checkin: (input: {
    household_id: string;
    date: string;
    slot: Slot;
    outcome: Outcome;
    note?: string | null;
    report_id?: string;
  }) =>
    request<CheckinResult>("/api/checkin", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  todos: () => request<{ items: TodoItem[] }>("/api/todos"),
  resolveEscalation: (
    id: string,
    resolution: "done" | "failed",
    note?: string,
  ) =>
    request<TodoItem>(`/api/escalations/${id}/resolve`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ resolution, note: note ?? "" }),
    }),
};

export const ROLE_LABEL: Record<Role, string> = {
  volunteer: "志愿者",
  grid: "网格员",
  admin: "社区管理员",
  family: "家属",
};

export const STATE_LABEL: Record<HouseState, string> = {
  green: "平安",
  yellow: "漏巡",
  orange: "存疑",
  red: "异常",
  grey: "暂停",
};

export const OUTCOME_LABEL: Record<Outcome, string> = {
  normal: "正常",
  unclear: "看不清",
  unmet: "未达成",
};

export const SLOT_LABEL: Record<Slot, string> = {
  morning: "早班",
  evening: "晚班",
};

export const ACTION_LABEL: Record<string, string> = {
  elder_call: "呼叫老人",
  family_call: "通知家属",
  family_notice: "待人工通知家属",
  b_angle_or_property: "B 角 / 物业上门",
  admin_review: "管理员复核",
  manual_review: "人工复核",
  manual_followup: "人工跟进",
  advise_emergency: "建议拨打 120 / 110",
};

export const TIER_LABEL: Record<number, string> = {
  0: "第 0 分钟",
  5: "第 5 分钟",
  15: "第 15 分钟",
  30: "第 30 分钟",
};

export const ESCALATION_STATE_LABEL: Record<EscalationState, string> = {
  todo: "待处理",
  done: "人工完成",
  failed: "处置未完成",
};

export const NOTIFICATION_LABEL: Record<Exclude<NotificationStatus, null>, string> = {
  not_sent: "系统未发送",
  manual_unverified: "人工处理，送达未核验",
};
