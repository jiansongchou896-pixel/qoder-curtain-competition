# P1 修复方案（隔离副本）

日期：2026-11-17。分支：`fix/p1-isolated`。仅本工作区与本地内存测试，不读取原项目，不安装依赖，不派生代理，不发布、迁移、发送真实通知、推送或自动 commit。`REVIEW.md` 与 `review-evidence.mjs` 不改动。

接续时已有方案和部分实现；完整阅读审核证据、业务源码、fixture 和测试后，在继续改代码前补写了修订语义。此文件现整理为最终实施方案；实施结果另见 `P1-IMPLEMENTATION.md`。

## 契约与共同基础

只读用户点名允许的资料，根目录为 `D:\Skip\Qoder CN\resources\extensions\qoder.sites\dist\plugin\skills\sites-building`：

- `references/function-backend.md`：Function 负责站内角色/资源权限；Tenant RLS 仅隔离站点；必须验证 Gateway-only ingress，SDK 本地测试不能证明 Provider 直连被阻断。
- `assets/function-backend/index.ts`、`routes.mjs`：`createSiteContext`、`requireUser(ctx).id`、`eq/order/limit`、条件 update/select、数据库唯一键示例。
- `assets/function-backend/schema.sql`、`dev/local.mjs`：主键、建表 UNIQUE、内存依赖注入范式。
- `references/database-migration.md`：受限 DDL 支持建表、ADD COLUMN、普通索引；不支持任意 ALTER CONSTRAINT、触发器、事务函数等。
- `references/application-auth.md`：默认 `ctx.user`/`requireUser()` 是平台身份，与应用账号及数据库凭据不同。

没有确认 `gt`/offset/游标分页方法；不使用这些未经证实的方法，不伪造 `_qoder`。所有资料仅作只读契约参考，不是部署授权。

`application({db, BackendError, resolveActor, now, limits})` 注入依赖；缺少可信解析器返回 503。纯业务时间、五态、确定性 UUID 在 `functions/domain.mjs`。

## P1-1 日期、五态与人工处置

1. 业务日期/时间固定 Asia/Shanghai。早班约定为 open_time，晚班为 close_time。超过约定后 15 分钟仍无该日该班记录为漏巡；刚到宽限边界仍不漏巡。默认班次 15:00 前早班、之后晚班，与设备时区无关。
2. 读日期必须是真实日历日期且不晚于上海今日；非法/未来日期 400。写入只接受上海今日，非今日返回 409 `date_not_today`。本版本不开放历史补录或未来打卡；历史只读。
3. 五态由同一函数推导：暂停/退出灰；当前未解决高风险或 failed 为红；其余当前未解决待复核/待通知为橙；该日 unmet 未经对应人工跟进完成为红，unclear 未经人工复核完成为橙；到期无记录为黄；其余绿。无效约定时间保守为橙。
4. 绿仅表示“当前无未解决风险且未漏巡”，包括尚未到约定时间；不代表已经完成巡查。查询历史日时叠加当前未解决风险，不伪称历史状态快照。历史巡查不当作今日打卡；未解决任务跨日保留。
5. `households.state` 保留兼容列，不再参与业务判定；看板按户 ID 绑定状态后排序，家属、任务、summary 使用同一推导。normal 不关闭任何未解决任务。
6. unclear 只建 `manual_review/todo`；unmet 建 `manual_followup/todo` 和 `family_notice/todo`。没有自动报警、联系或通知服务。
7. 任务主键为稳定 UUID(`patrol_id|action`)；重复/并发不重复插入。再次异常观察将 done 任务条件重开 todo，保留原人工记录；todo/failed 保留，不能沿用旧结案掩盖新风险。
8. admin/grid 才能人工处理：todo→done/failed，failed→done。按 id+旧 state+旧 note 条件更新，0 行返回 409，追加真实操作者、角色、上海时间与备注。家属/志愿者 403。
9. 只有对应复核/跟进/管理员复核完成才能解除异常结果；仅完成 elder_call 或 family_notice 不能替代安全复核。failed 留在待办并保持红色。
10. 暂停/退出不派发、打卡及继续处置返回 409。历史任务保留，列表带 consent_state 并冻结操作，不删去原风险。暂停恢复/撤回操作接口不在本次范围。
11. 通知 todo/failed 标 `not_sent`，人工 done 标 `manual_unverified`。预置 family_call/done 同样“送达未核验”。不把人工动作或模拟状态称作系统已发送/已送达。
12. 志愿者页面按上海日界线/班次变化（30 秒检查）及恢复焦点刷新，过期 409 后重读，不自动重放写入；展示时间显式上海时区。其余页面状态在读取时计算，不声称实时推送。

巡查与事件生成不是跨表事务。部分失败必须返回错误；相同打卡显式重试补齐确定性任务。本地注入故障测试不等于真实数据库故障一致性；该能力保留 pending，不伪造事务。

## P1-2 可信身份与权限

`functions/index.ts` 注入生产适配器。`GATEWAY_INGRESS_VERIFIED=false`，在真实入口隔离未验证前，业务请求全部 503 `ingress_unverified`（health 例外）。不允许客户端或 HTTP 头改变此开关。

入口验证后的解析顺序：可信 `requireUser(ctx).id` → 服务端 identities.user_id → people.id/role → assignments 或 family_links 的户范围。匿名 401，无应用映射/未知角色 403，映射库不可用 503。admin/grid 在单 Site=单社区模型内全户；不支持一站多社区自动隔离。

不读取请求 JSON 或任意 HTTP 头内的 role/person_id/household_ids。巡查 volunteer_id 记录真实操作者，不再冒用排班 A 角。dev 仅将显式 actor key 转为测试平台用户，复用同一生产映射器；本地服务绑定 127.0.0.1，默认 admin 和 x-dev-actor 只属于内存开发入口，不能作为生产认证。

| 路径 | volunteer | admin/grid | family |
| --- | --- | --- | --- |
| me/summary | 本人/分配户 | 本人/全社区 | 本人/绑定户 |
| board/tasks/checkin | 仅分配户，写入还要求 active | 全社区，写入还要求 active | 403 |
| family-households/family | 403 | 任意户 | 仅绑定户，跨户 403 |
| todos/resolve | 403 | 可读/可人工处理 active 户 | 403 |

除 health 外匿名均需认证。家属路径在服务端按授权户查询，不加载全社区 board；无户返回空数组，UI 显示无绑定户。保留登录、无权限、服务不可用错误态；不增加角色选择器。

所需但不应用的建表方案：

```sql
CREATE TABLE app.identities (
  user_id text PRIMARY KEY,
  person_id uuid NOT NULL UNIQUE REFERENCES app.people (id),
  created_at timestamptz NOT NULL
);
CREATE INDEX identities_person_idx ON app.identities (person_id);
CREATE TABLE app.family_links (
  id uuid PRIMARY KEY,
  household_id uuid NOT NULL REFERENCES app.households (id),
  person_id uuid NOT NULL REFERENCES app.people (id),
  created_at timestamptz NOT NULL,
  UNIQUE (person_id, household_id)
);
CREATE INDEX family_links_person_idx ON app.family_links (person_id);
```

真实 user.id 映射、角色、家属归属须由社区负责人核实后在单独授权流程配置，不从浏览器收集授权。fixture 中 local-* 与样例关系不是生产配置。

## P1-3 跨实例唯一性与旧数据

- 精确按户+日+班查询，严格有界且满界限失败。0 条时生成 `stableUuid('patrol', household_id|date|slot)`，依靠共享数据库 PRIMARY KEY 原子排斥重复。插入报错后按同一主键回读，存在则更新同一行，不存在返回错误。不靠进程锁、Map 或前端按钮。
- 1 条旧随机 ID 记录原位更新，保留主键与关联。2 条及以上旧重复记录返回 409 `legacy_duplicates_pending`，读状态和写入均不自动挑“正常”的一条，不删除、不合并历史证据。超过查询界限返回 503，写前失败。
- 所有更新指向同一记录；并发更新采用最后成功写入结果。旧未解决任务不会被 normal 清除。异常任务也使用确定性主键+冲突回读。
- 本地两个独立 application 共享同一 memoryDb，验证首写、更新、unmet、normal/unmet 混合并发，以及人工条件处置竞态。fixture 只模拟 PRIMARY KEY 约束，未添加 patrol 业务键伪约束替生产兜底。
- 上线前必须停用旧随机 ID 写入端，审计全部重复业务键和未关联异常，人工核对并迁移任务关联。若旧端并行写入，确定性 ID 不能阻止它继续创建随机 ID；该边界必须 pending。
- 建议未来表创建时加 `UNIQUE(household_id,patrol_date,slot)`。受限 DDL 不支持给旧表任意 ADD CONSTRAINT；不能把该 SQL 当作已获支持的迁移。本次 schema.sql 不变，未创建或应用迁移计划。旧表重建/切换需另行方案与授权。

## P1-4 有界完整读取

只调用已确认的 eq/order/limit。需要全集的查询最多请求 1000 行，结果为满页即 503 `result_too_large`，不返回部分数据。没有可靠分页契约，因此不声称支持任意规模的全集。

- 户：admin/grid 全户有界查询；家属/志愿者逐授权 ID 查询。
- 今日任务/看板：逐授权户+业务日期精确取 patrol；按每户 todo/failed 取 open 任务，按当日异常 patrol_id 取 done 处置。无需整表取历史巡查和已完成任务。
- 目录：逐户取 assignment，再按人员 ID 查询，不整表取 people。
- 家属最近：eq(household_id)+order(checked_at/created_at,desc)+limit(14)，明确是最近 14 条，不称完整历史。当前状态另外读取全部有界 open 与该日对应完成记录。
- 查重：精确业务键有界查询，不受其他户/其他日期 1000+ 行影响。
- 待办统计：每户每状态有界结果的完整合计；跨户合计可超过 1000。若任何子集达到上限，整体失败。
- 999 户、每户同状态 999 任务等是当前保守全集容量边界（满 1000 也失败）；大社区完整分页为 partial/pending。真实 SDK 对 limit 是否另有更低截断仍须平台验证，不能由内存模拟证明。

建议但未应用的普通索引：patrols(household_id,patrol_date,slot)、escalations(household_id,state)、escalations(patrol_id,state)、patrols(household_id,checked_at)。按实际 schema 与平台校验审查，不操作生产。

## 验收与交付

保留 dev/check.mjs 原 22 项意图，只更新可信测试身份和固定上海时钟。新增 identity/state/concurrency/pagination/time/boundaries 套件，独立入口失败必须非零退出。边界覆盖权限、排序后状态、旧随机 ID/重复数据、异常再发、失败续办、跨日、暂停/退出、部分写入、1000+ 历史/目录/待办及容量失败。

运行 `npm run check:api`、`npm run check:p1`、`npm run build`，报告实际退出码与断言数。构建只覆盖前端；Deno/注入 SDK 缺失时不运行或冒称 check:function 通过。真实网关、数据库主键/条件写入/事务、迁移和通知能力均标 pending。交付报告后停止，等待主会话独立验收与保存。
