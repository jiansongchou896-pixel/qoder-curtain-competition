-- 窗帘之约 数据模型（V3 草案；本轮不执行迁移）
-- 只使用迁移接口支持的受限 PostgreSQL 子集：
-- 类型限 boolean/integer/bigint/text/uuid/timestamptz/jsonb；日期用 text 存 YYYY-MM-DD；
-- 索引只写普通列名；不含 CHECK/触发器/GRANT/RLS，也不含任何 INSERT。
-- 演示数据通过 insert_database_rows 灌入，不进迁移。
-- 新增列/表需要在真实平台单独评估受限 ALTER 与历史数据回填。

CREATE TABLE app.households (
  id uuid PRIMARY KEY,
  elder_name text NOT NULL,
  building text NOT NULL,
  unit text NOT NULL,
  room text NOT NULL,
  window_note text NOT NULL,
  open_time text NOT NULL,
  close_time text NOT NULL,
  state text NOT NULL,
  consent_state text NOT NULL,
  pause_reason text,
  consent_scope text,
  consent_recorded_by uuid,
  consent_recorded_at timestamptz,
  contact_note text,
  created_at timestamptz NOT NULL
);

CREATE TABLE app.people (
  id uuid PRIMARY KEY,
  display_name text NOT NULL,
  role text NOT NULL,
  phone text,
  created_at timestamptz NOT NULL
);

CREATE TABLE app.assignments (
  id uuid PRIMARY KEY,
  household_id uuid NOT NULL REFERENCES app.households (id),
  person_id uuid NOT NULL REFERENCES app.people (id),
  angle text NOT NULL,
  created_at timestamptz NOT NULL
);

CREATE TABLE app.patrols (
  id uuid PRIMARY KEY,
  household_id uuid NOT NULL REFERENCES app.households (id),
  volunteer_id uuid NOT NULL REFERENCES app.people (id),
  patrol_date text NOT NULL,
  slot text NOT NULL,
  outcome text NOT NULL,
  note text,
  checked_at timestamptz,
  created_at timestamptz NOT NULL
);

CREATE TABLE app.escalations (
  id uuid PRIMARY KEY,
  patrol_id uuid NOT NULL REFERENCES app.patrols (id),
  household_id uuid NOT NULL REFERENCES app.households (id),
  tier integer NOT NULL,
  action text NOT NULL,
  state text NOT NULL,
  note text,
  progress text,
  owner_person_id uuid,
  accepted_at timestamptz,
  next_due_at timestamptz,
  result text,
  result_method text,
  completed_at timestamptz,
  transfer_to_person_id uuid,
  transfer_at timestamptz,
  transfer_receipt_at timestamptz,
  next_follow_up_at timestamptz,
  follow_up_owner_id uuid,
  review_reason text,
  review_method text,
  second_person_id uuid,
  second_person_at timestamptz,
  repeat_anomaly boolean,
  parent_event_id uuid,
  created_at timestamptz NOT NULL
);

CREATE TABLE app.consent_records (
  id uuid PRIMARY KEY,
  household_id uuid NOT NULL REFERENCES app.households (id),
  authorized_person text NOT NULL,
  method text NOT NULL,
  scope text NOT NULL,
  recorded_by uuid NOT NULL REFERENCES app.people (id),
  recorded_at timestamptz NOT NULL,
  note text
);

CREATE TABLE app.service_requests (
  id uuid PRIMARY KEY,
  household_id uuid NOT NULL REFERENCES app.households (id),
  request_type text NOT NULL,
  status text NOT NULL,
  reason text NOT NULL,
  proposed_open_time text,
  proposed_close_time text,
  requested_by uuid NOT NULL REFERENCES app.people (id),
  requested_role text NOT NULL,
  requested_at timestamptz NOT NULL,
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_note text,
  verification_method text,
  resulting_consent_state text
);

CREATE TABLE app.emergency_events (
  id uuid PRIMARY KEY,
  household_id uuid NOT NULL REFERENCES app.households (id),
  initiated_by uuid NOT NULL REFERENCES app.people (id),
  facts text NOT NULL,
  contacts text NOT NULL,
  state text NOT NULL,
  accepted_by uuid,
  accepted_at timestamptz,
  progress_note text,
  follow_up_at timestamptz,
  follow_up_owner_id uuid,
  result text,
  closed_at timestamptz,
  created_at timestamptz NOT NULL
);

CREATE TABLE app.event_actions (
  id uuid PRIMARY KEY,
  escalation_id uuid NOT NULL REFERENCES app.escalations (id),
  action text NOT NULL,
  actor_person_id uuid NOT NULL REFERENCES app.people (id),
  note text,
  created_at timestamptz NOT NULL
);

CREATE INDEX households_state_idx ON app.households (state);
CREATE INDEX people_role_idx ON app.people (role);
CREATE INDEX assignments_household_idx ON app.assignments (household_id);
CREATE INDEX assignments_person_idx ON app.assignments (person_id);
CREATE INDEX patrols_date_slot_idx ON app.patrols (patrol_date, slot);
CREATE INDEX patrols_household_idx ON app.patrols (household_id);
CREATE INDEX escalations_household_idx ON app.escalations (household_id);
CREATE INDEX escalations_patrol_idx ON app.escalations (patrol_id);
CREATE INDEX escalations_owner_idx ON app.escalations (owner_person_id);
CREATE INDEX consent_household_idx ON app.consent_records (household_id);
CREATE INDEX service_requests_household_idx ON app.service_requests (household_id);
CREATE INDEX service_requests_status_idx ON app.service_requests (status);
CREATE INDEX emergency_household_idx ON app.emergency_events (household_id);
CREATE INDEX emergency_state_idx ON app.emergency_events (state);
CREATE INDEX event_actions_escalation_idx ON app.event_actions (escalation_id);
