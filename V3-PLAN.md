# V3 实施计划（A01–A19）

日期：2026-11-18。依据：`PRODUCT-V3.md`、`QODER-V3-TASKS.md`。工作区：`curtain-review-20261117`，分支 `fix/p1-isolated`，承接现有未提交 P1 改动。原项目、生产入口、真实数据/通知、发布与迁移不在本轮范围。

## 1. 与现有实现的差距

| 领域 | 现有 P1 | V3 缺口 |
| --- | --- | --- |
| 事实用语 | 状态仍显示“平安/正常”，首页有“零设备/平安守护”措辞 | 需改为“约定状态已达成”“无需新增数字操作”等事实用语，禁止由窗帘推出健康 |
| 三类状态 | 只有五态颜色 + 事件 todo/done/failed | 需拆服务状态、当轮观察、事件进度/结果；颜色必须配文字 |
| 初次异常 | `unmet` 立即进入红色，`unclear` 橙色 | 初次未达成/无法观察先进入普通待确认；仅有重复异常、逾期未接手、人工紧急事件等进入优先红色 |
| 无观察 | 未到截止时默认绿色 | 未到轮次/无观察必须显示“待观察”，不能显示已达成 |
| 暂停/紧急 | 暂停户拒绝普通打卡，无独立紧急入口 | 新增人工紧急事件，暂停户可发起；退出户拒绝；暂停不自动关闭旧事件 |
| 申请核实 | 无申请接口，家属页只提示联系社区 | 新增暂停/恢复/改约申请、管理员批准/拒绝、原因与审计 |
| 计时/回执 | 只有事件 tier，响应式读取，无截止/接手/转交/回执字段 | 新增 created_at/next_due_at/owner/accepted_at/progress/result/transfer/next_follow_up；显式模拟时钟 |
| 非照片复核 | `unclear` 生成 manual_review，但无结构化原因/第二人记录 | 新增复核原因、方式、第二人、时间；不依赖照片 |
| 接手/转交 | 仅管理员 done/failed | 新增接手、转交待回执、回执、结果、下次跟进；转交不自动完成 |
| 建档授权 | 数据只来自 seed | 新增管理员最小建档 + 授权记录 + A/B 指派 |
| 演示实例 | 单内存 DB，刷新丢改动；无重置/时钟 | dev fixture 增加实例存储、token、刷新恢复、仅自身重置、模拟时钟 |
| 指标 | 无 | 新增可复算漏巡、复核超时、接手/确认时长、结果分布、无样本状态 |
| 文档/UI | 三页基础流程 | 更新 README、五步演示、能力与未接入边界 |

## 2. 数据变化（schema 草案，本轮不迁移）

保留现有表，新增：

- `households`：`consent_scope`、`consent_recorded_by`、`consent_recorded_at`、`contact_note`（虚构演示）；服务状态仍用 `consent_state`。
- `escalations`：`progress`（pending/in_progress/transferred/unverified/completed）、`owner_person_id`、`accepted_at`、`next_due_at`、`result`、`result_method`、`completed_at`、`transfer_to_person_id`、`transfer_at`、`transfer_receipt_at`、`next_follow_up_at`、`follow_up_owner_id`、`review_reason`、`review_method`、`second_person_id`、`second_person_at`、`repeat_anomaly`、`parent_event_id`。
- `emergency_events`：独立人工紧急记录，含户、发起人、事实、已联系对象、接手人、进展、时间。
- `service_requests`：暂停/恢复/改约/退出申请，含申请人、角色、理由、状态、核实人、核实时间、结果。
- `consent_records`：建档授权记录，含授权人、方式、范围、记录人、时间。
- `event_actions`：结构化动作/回执/转交/跟进审计，按事件和动作幂等。

新增表不依赖 CHECK/触发器/RLS；真实迁移、历史 ALTER 和唯一约束仍需平台验证。

## 3. 事件与状态语义

### 3.1 三类状态

- 服务状态：`active` / `paused` / `withdrawn`，单独展示；暂停不删除或关闭事件。
- 当轮观察：`pending`（轮次未到）、`achieved`、`unmet`、`unclear`、`missed`（到期后无记录或迟补）、`not_started`。保留原始 outcome、checked_at、记录人。
- 事件：`pending_accept`、`in_progress`、`transferred`、`unverified`、`completed`；结果 `contact_confirmed`、`signal_verified`、`referred`、`unverified`。

### 3.2 看板颜色（只作摘要，文字必须同时展示）

- 灰：服务暂停/退出；仍显示未闭环事件数量与事实。
- 红：独立人工紧急事件；逾期未接手的普通事件；重复异常；已到跟进时间的未核实事项。
- 橙：初次未达成/无法观察的普通待确认事件（未逾期）；观察未达成但事件已记录结论。
- 黄：本轮已到截止且未观察（漏巡），或仅有迟补记录。
- 蓝：轮次未到且尚无观察（待观察）。
- 绿：本轮已到截止的观察均为约定的“已达成”，且无未闭环/未核实事件。绿色只表示本轮信号事实，不表示健康或全天安全。

空样本/未来轮次绝不显示绿。颜色均附文字。

### 3.3 计时

- 普通事件创建即记录 `created_at`、`next_due_at`。首次复核截止为创建后 5 分钟；5/15/30 分钟节点是演示预案，不是医学安全时间。
- 读取或显式 sweep 时基于持久时间戳重算；不使用页面计时器作为唯一依据。
- 幂等升级动作按 `parent_event + node` 派生稳定键；已完成的动作不再生成。
- 无后台 worker 时只承诺“打开/刷新后计算到期”，不声称离线自动通知。

## 4. 兼容策略与旧语义迁移

必须保留：双实例共享 DB 并发、同一观察单重放、不同观察单首报收敛、结案后再报不丢失、跨日拒绝、越权拒绝、暂停写入拒绝、生产入口 fail closed。

明确改变：

1. 初次 `unmet` 从红改为普通待确认（橙）；短时内未接手才升级红。
2. 初次 `unclear` 同理只进入普通复核；若无照片、无联系仍不判定住户危险。
3. 未到轮次且无记录从绿改为蓝“待观察”；无观察不显示已达成。
4. 关闭事件不自动把未达成观察改成已达成；只有后续“已达成”观察才可显示绿。
5. 旧的 `state === 'red'` 断言仅在“重复异常/逾期/紧急”场景保留；其余改为橙/黄/蓝并补 V3 断言。

两条 `dev/codex-acceptance-*.mjs` 不改：复发脚本的结案后再报属于重复异常，仍为红；竞态脚本只断言开放任务收敛，语义不变。

## 5. 演示实例与模拟时钟

- 仅 dev fixture 实现 `/api/demo/instance`：创建、读取、重置、推进模拟时间；生产 `functions/index.ts` 不注册这些路由，reset 不暴露。
- 每实例独立 `memoryDb(buildSeed())` + 独立 clock offset + 不可猜测 token；请求带 `x-demo-instance` / `x-demo-token`，错误 token 拒绝。
- 前端 localStorage 保存实例 id/token 与演示角色；刷新恢复；新建生成新实例；重置仅当前实例。
- 角色切换用 `x-dev-actor`，UI 明示“演示身份”，不能作为真实认证证据。
- 模拟时钟仅推进当前实例；所有事件截止由该实例 now 计算。真实时钟与模拟时钟不混用。

## 6. API 最小集合

保留：`health/me/summary/board/tasks/family-households/family/checkin/todos/resolve`。

新增：

- `POST /api/households`（admin）：最小建档、授权记录、A/B 指派。
- `POST /api/emergencies`、`GET /api/emergencies`、`POST /api/emergencies/:id/progress`。
- `GET/POST /api/service-requests`、`POST /api/service-requests/:id/review`。
- `POST /api/escalations/:id/accept|transfer|receipt|review|result`。
- `POST /api/events/sweep`：幂等计算到期节点。
- `GET /api/metrics`（admin）。
- 过期/暂停/越权均服务端拒绝；所有新操作记录 actor 与时间。

## 7. 实施顺序

1. 领域纯函数：状态拆分、时限、稳定键、指标。
2. 路由：建档、申请、紧急、接手/转交/回执/结果/复核、sweep、metrics。
3. seed/schema 草案和 fixture 演示实例。
4. 前端：事实用语、状态拆分、五步流程、实例/时钟/重置、指标页。
5. V3 回归：A01–A19 对应断言 + 跨日/越权/重放/并发保留。
6. 迁移旧语义断言并逐条记录；运行 API/P1/两个补测/V3/构建。
7. 更新 README、`V3-IMPLEMENTATION.md`，停止等待 Codex。

## 8. 待验证边界

真实平台身份、Gateway-only、真实数据库迁移/事务/唯一约束、后台调度、短信/电话/推送回执、照片与留存删除、公网多访客共享。本轮只交付本地虚构实例，不把本地效果写成平台或公网通过。
