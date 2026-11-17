// 把 dev/seed.mjs 的样例数据转成 insert_database_rows 的 cells 载荷。
// 用法：node dev/export-rows.mjs households
import { buildSeed } from './seed.mjs';

const COLUMNS = {
  households: ['id', 'elder_name', 'building', 'unit', 'room', 'window_note', 'open_time', 'close_time', 'state', 'consent_state', 'pause_reason', 'created_at'],
  people: ['id', 'display_name', 'role', 'phone', 'created_at'],
  assignments: ['id', 'household_id', 'person_id', 'angle', 'created_at'],
  patrols: ['id', 'household_id', 'volunteer_id', 'patrol_date', 'slot', 'outcome', 'note', 'checked_at', 'created_at'],
  escalations: ['id', 'patrol_id', 'household_id', 'tier', 'action', 'state', 'note', 'created_at'],
};

const INTEGER = new Set(['tier']);

const table = process.argv[2];
if (!COLUMNS[table]) {
  console.error(`未知表：${table}，可选 ${Object.keys(COLUMNS).join(', ')}`);
  process.exit(1);
}

const seed = buildSeed();
const rows = seed[table].map(row => ({
  cells: COLUMNS[table].map(column => {
    const value = row[column];
    if (value === null || value === undefined) {
      return { type: 'null', column };
    }
    return {
      type: INTEGER.has(column) ? 'integer' : 'text',
      column,
      value: String(value),
    };
  }),
}));

console.log(JSON.stringify({ tableName: table, rowCount: rows.length, rows }));
