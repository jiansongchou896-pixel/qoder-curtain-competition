// 同源业务 API。浏览器不接触数据库凭证，只调用 Function。
const BASE = "/functions/v1/app";

export type HouseState = "green" | "yellow" | "orange" | "red" | "grey";
export type Outcome = "normal" | "unclear" | "unmet";
export type Slot = "morning" | "evening";
export type ConsentState = "active" | "paused" | "withdrawn";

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
};

export type Board = {
  date: string;
  generated_at: string;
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
  state: "todo" | "done" | "failed";
  note: string | null;
  created_at: string;
};

export type Family = {
  household: BoardHousehold;
  patrols: Patrol[];
  escalations: Escalation[];
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { accept: "application/json", ...init?.headers },
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => null);
    throw new Error(String(detail?.error ?? `请求失败（${response.status}）`));
  }
  return (await response.json()) as T;
}

export const api = {
  board: (date?: string) =>
    request<Board>(`/api/board${date ? `?date=${date}` : ""}`),
  tasks: (slot: Slot, date?: string) =>
    request<Tasks>(
      `/api/tasks?slot=${slot}${date ? `&date=${date}` : ""}`,
    ),
  family: (householdId: string) =>
    request<Family>(`/api/family?household=${householdId}`),
  checkin: (input: {
    household_id: string;
    date: string;
    slot: Slot;
    outcome: Outcome;
    note?: string | null;
  }) =>
    request<{ patrol: Patrol; created: boolean }>("/api/checkin", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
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
  b_angle_or_property: "B 角 / 物业上门",
  admin_review: "管理员复核",
  advise_emergency: "建议拨打 120 / 110",
};

export const TIER_LABEL: Record<number, string> = {
  0: "第 0 分钟",
  5: "第 5 分钟",
  15: "第 15 分钟",
  30: "第 30 分钟",
};
