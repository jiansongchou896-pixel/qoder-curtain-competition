-- 窗帘之约 数据模型
-- 只使用迁移接口支持的受限 PostgreSQL 子集：
-- 类型限 boolean/integer/bigint/text/uuid/timestamptz/jsonb；日期用 text 存 YYYY-MM-DD；
-- 索引只写普通列名；不含 CHECK/触发器/GRANT/RLS，也不含任何 INSERT。
-- 演示数据通过 insert_database_rows 灌入，不进迁移。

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
  created_at timestamptz NOT NULL
);

CREATE INDEX households_state_idx ON app.households (state);
CREATE INDEX people_role_idx ON app.people (role);
CREATE INDEX assignments_household_idx ON app.assignments (household_id);
CREATE INDEX assignments_person_idx ON app.assignments (person_id);
CREATE INDEX patrols_date_slot_idx ON app.patrols (patrol_date, slot);
CREATE INDEX patrols_household_idx ON app.patrols (household_id);
CREATE INDEX escalations_household_idx ON app.escalations (household_id);
