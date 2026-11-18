# P1 修复实施与验收交接

日期：2026-11-17。当前分支 `fix/p1-isolated`。本报告是修复自测交接，**待主会话 Codex 独立验收后保存**，不是生产验收结论。

本次接续检查了已有未提交代码和 P1 方案，保留已完成部分，补齐身份字段、查询边界、状态排序、异常再发、失败续办、暂停历史及故障回归；并修复独立验收指出的两个遗漏：结案后再次 `unmet` 被旧结案覆盖，以及不同 `report_id` 并发首报重复建单。没有派生代理、安装依赖、自动 commit、发布、公开站点、推送、调用真实通知或操作生产/迁移数据库；未读取或修改用户禁止访问的原项目。仅只读了用户点名的 Qoder 附带资料，没有执行其中的部署步骤。

## 修复状态

| 项目 | 本地实现与结果 | 总体状态与待验证部分 |
| --- | --- | --- |
| P1-1 五态/人工处置 | 已联动打卡、待办、人工完成/失败、通知未发送标识；状态、权限、暂停、跨日与故障测试通过 | 本地实现完成；跨表故障一致性/真实环境为 partial/pending。未接真实通知，未声称送达 |
| P1-2 可信身份 | 可信平台身份适配、服务端映射、角色/户范围、真实记录人；家属不读取社区 board | partial/pending：网关隔离未验证，生产业务入口刻意 fail closed；映射表与真实账号配置未应用 |
| P1-3 并发唯一 | 确定性 UUID 主键+共享 DB 主键冲突回读；同一 patrol/action 的数据库键不依赖客户端 `report_id`，按历史代际派生；两个独立 application 共享内存 DB 的复发/竞态验收通过 | partial/pending：真实主键原子行为/SDK 写入及旧端停用未验证；跨表非事务的并发人工结案与再报只能安全失败 409；旧重复数据阻断等待核对 |
| P1-4 1000 行问题 | 下推户/日期/状态过滤；最近 14 条显式排序；全集满界限明确失败；1000+ 数据测试通过 | partial/pending：没有已确认的通用分页方法，超容量全集明确 503；真实 SDK 限额/索引/性能未验证 |

不能将本表解释为“四项生产 P1 全部修复并验收完成”。前端构建也不等于 Function 验证。

## P1-1 具体行为与语义

- `functions/domain.mjs` 统一 Asia/Shanghai 日期、班次、真实日历日期、约定后 15 分钟宽限和五态。15:00 为默认班次切换时间；正好到宽限边界不漏巡。
- 五态优先考虑暂停/退出（灰）、未解决高风险/失败（红）、未解决复核/通知（橙）；该日 unmet/unclear 无对应人工安全跟进完成仍为红/橙；到期无记录为黄；其余绿。绿包含未到约定时刻，表示当前无未解决风险/漏巡，不代表完成巡查。无效约定时间保守为橙。
- normal 只更新观察，不自动清除 open 风险。unclear 仅创建人工复核，不自动报警。unmet 创建可追踪的人工跟进和待人工通知任务。同一巡查轮按 patrol/action 的稳定键去重，再报按历史代际派生新键，不用客户端观察单 ID 当任务键。
- 同一 patrol/action 的去重键由 patrol ID、动作和历史代际派生，不使用客户端 `report_id` 作为任务主键。不同观察单并发首报会撞同一数据库主键，冲突后回读同一条开放任务；已有开放任务时不同观察单也归并，不会各自建一套跟进/通知。旧 `done` 行保持不动，新一轮异常按上一条历史事件 ID 派生确定的新代际键。
- `report_id` 只作为可选观察单标记写入 note，用于识别重放：同一观察单重复提交（含任务已结案）不重开、不重复建单。无 `report_id` 的重复提交在结案后视为新观察，原位重开并追加历史；失败项可再次人工完成。不同 `report_id` 的新意图在结案后创建新代际任务，保留旧处置历史。
- 人工处置使用单行状态 CAS（id+旧 state），条件更新只有一方成功，note 仅追加。状态迁移允许 todo→done/failed、failed→done；重复终态 409。写入后校验本轮新意图确有开放任务，若并发结案抢先则再协调一次，仍失败返回 409 `risk_state_changed`，不错误返回成功。家属和志愿者均 403。
- 前端打卡失败重试复用同一 `report_id`（同户同结果意图），成功后清除；换结果或成功后的新点击才生成新观察单，避免重试被当成新意图重复建单。
- 暂停/退出户不出现在任务中，打卡与继续处置拒绝 409；保留原巡查和未解决任务，待办带 consent_state 并冻结操作。没有实现暂停/撤回/恢复管理接口；本次测试只在内存修改授权状态。
- 当前未解决任务跨日继续阻止变绿；旧日巡查不算今日打卡。历史看板叠加当前风险，不是历史状态快照。`households.state` 为兼容列，不参与推导。
- 看板先按户 ID 绑定推导状态再按门牌排序，避免排序导致颜色串户。任务、看板、summary、家属状态使用同一函数。
- 通知任务 todo/failed=`not_sent`；人工 done=`manual_unverified`，包括 seed 的 family_call/done。UI 显示“系统未发送/人工处理，送达未核验”，没有创建模拟生产通知服务。
- 志愿者页按上海日界线/15:00 班次变化检查刷新（每 30 秒）及恢复焦点重读。非今日打卡 409 后刷新，不重放写入。前端展示时间显式上海时区。Admin/Family 仍在读取时计算状态，没有实时推送。

巡查与任务不是一个事务。注入测试覆盖“巡查及跟进已写入、通知任务失败”：响应 503、状态保持风险，显式重试补齐而不重复。该测试不证明所有故障时序的安全性：例如异常写入与 normal 并发、任务持久化前失败，无法依靠当前跨表非事务流程保证完整事件留痕。需要平台事务/持久命令或经过验证的恢复机制另行评审，未宣称全场景 exactly-once。生产入口继续关闭。

## P1-2 平台身份与授权

生产入口为 `functions/index.ts`，可信映射器为 `functions/identity.mjs`。从平台 `requireUser(ctx).id` 查 `identities.user_id`，再从 people 读取角色，从 assignments/family_links 读取户范围。不是从请求头、body、客户端选择的角色或排班 A 角推断操作者。

`GATEWAY_INGRESS_VERIFIED = false` 未改为 true。此时全部业务路由返回 503 `ingress_unverified`，匿名 health 仍可 200。401/403 权限测试是在明确模拟“可信入口已建立”的本地依赖中执行；**没有在生产验证匿名 401，也没有证明 Provider 直连隔离**。

可信入口前提满足后：匿名 401；跨角色/跨户 403；未知角色与未配置身份 403；映射表不可用 503；合法 A/B 写真实操作者。admin/grid 在单站单社区模型内全户可见；一站多社区模型尚未实现，不能据此声称有社区间隔离。

家属页面只调用 family-households/family，不调用 board。服务端 household/patrol/escalation 查询也按绑定户过滤；边界测试记录真实查询谓词验证没有先加载全社区再裁剪。无绑定户返回空列表并显示明确空态，登录、无权限、入口不可用有可理解提示。

dev fixture 仅把固定 actor key 转成 `{id:'local-*'}` 后复用生产映射器。开发 HTTP 服务仅绑定 127.0.0.1，默认 admin、可用 x-dev-actor 切换**内存测试身份**；生产适配器不读取这些头或 devActor。它不是生产登录实现，也不能作为网关可信性的证据。

## P1-3 唯一性与旧数据

`stableUuid` 用标准 WebCrypto SHA-256 派生 128 位稳定 UUID，设置 UUID 版本/variant 位。只是 UUIDv5 外形，不是声称标准 SHA-1 UUIDv5 算法。

同户同日同班先精确查重：0 条插入稳定主键；主键冲突后回读并更新同一行；1 条旧随机 ID 原位更新；多条重复记录 409 `legacy_duplicates_pending`，不自动删除、不选正常行掩盖异常。所有状态读取对查询日同键重复同样阻断。超过候选查询界限返回 503，不按前 100 条判断。

任务键不包含客户端 `report_id`：首轮为 `stableUuid('escalation', `${patrol.id}|${action}`)`；结案后的新意图为 `stableUuid('escalation', `${同动作最新事件.id}|next`)`，因此不同 `report_id` 的并发首报/再报会派生同一数据库键。写入冲突按主键回读；仍冲突则查找同 action 的开放任务并归并。重放由 note 中的观察单标记识别，不依赖主键。第三方历史写入器若继续生成随机事件 ID，仍可能破坏这一收敛前提，必须与巡查写入端一起停用。

fixture 只模拟已有 schema 的 PRIMARY KEY 排斥重复，没有额外在内存强加 patrol/escalation 业务唯一键。并发测试确实创建两个 application 实例共享 DB，不依赖进程 Mutex/Map。覆盖并发首写只有一个 created、同一返回 ID、更新旧随机 ID、不同 report_id 并发首报只产生一套开放任务、结案后不同 ID 并发再报收敛、并发人工结案与再报（成功或安全 409）、多轮重复、unmet 任务去重、normal/unmet 风险不被清除。

真实数据库 PRIMARY KEY 和条件更新的原子性、冲突返回格式、读写可见性及 SDK 行为均未通过本地模拟证明。跨表写入仍不是单一事务：巡查落库后若任务写入持续失败，最多返回 409/503 并保留可重试状态，不能保证故障中断下的事件完整留痕。所有写入端必须统一使用稳定主键；旧随机写入端并行运行仍可制造另一主键。历史异常无任务、历史重复记录及错误任务关联需要人工审计修复，不会被本程序自动重写。本次未迁移 schema，未清理真实数据。

## P1-4 查询完整性与容量

移除了前任实现中未经资料确认的 `.gt()` 分页。只使用 eq/order/limit，限制不是扩大 1000 数字：全集查询若返回 1000 行（或测试注入的更低界限）立即 503 `result_too_large`，整体不返回伪完整结果。

- 按授权户查询，再按户+日读取巡查。
- 每户 todo/failed 分别精确查询；按当日异常 patrol_id 读取 done，避免已完成历史淹没当前风险。
- 逐户读取 assignments，再按 person ID 读取展示名，避免整表 people/assignments 截断。
- 家属历史按户过滤、时间降序取最近 14 条，明确不是完整历史；状态另取有界当前风险。
- 精确户+日+班查重，不依赖历史全集。超过 1000 条其他日期巡查不再影响查重/今日任务。

已验证：1200 条历史后的今日记录、家属最近 14 条、正反插入顺序、1100+ 无关目录、1206 条跨户未完成任务完整统计；单户同状态 1001 任务、1005 户全集、身份映射满 1000 条均明确失败。计数完整性前提是各有界子查询未达到上限，**当前不支持任意规模全集分页**。

真实 SDK 的 limit 范围、是否存在比 1000 更低的服务端隐式截断、时间排序/复合过滤、索引及查询性能仍需目标环境验证。如果真实上限更低，必须先调整成已验证界限并维持满界限失败；不能静默运行。按户扇出查询会增加请求数，本地功能通过不代表生产性能通过。

## 平台契约来源与不确定性

资料根目录：`D:\Skip\Qoder CN\resources\extensions\qoder.sites\dist\plugin\skills\sites-building`。只读来源：

| 资料 | 实际依据 | 未能据此证明的事项 |
| --- | --- | --- |
| references/function-backend.md | Function 站内权限、Tenant 隔离、Gateway-only 前提、注入 SDK、不实现任意事务 | 本 Site 网关已封闭、现有部署 SDK 版本/运行行为 |
| assets/function-backend/index.ts、routes.mjs | requireUser(ctx).id、eq/order/limit、带谓词 update/select | 通用分页 API、部署实例可用性 |
| assets/function-backend/schema.sql | PRIMARY KEY、建表 UNIQUE、关联与索引 | 当前真实数据库存在业务唯一约束 |
| assets/function-backend/dev/local.mjs | 内存依赖注入、角色/故障测试方式 | 真实 SDK、数据库或网关验收 |
| references/database-migration.md | 受限建表/ADD COLUMN/普通索引；创建时 UNIQUE | 旧表 ADD CONSTRAINT 被支持（文档不支持任意此类 DDL） |
| references/application-auth.md | ctx.user/requireUser 为平台身份、应用凭据独立 | 第三方应用登录已接入（本次未实施） |

本地未创建 `_qoder/backend.mjs`，没有造假平台 SDK 文件。

## 需要但未应用的迁移与配置

`P1-PLAN.md` 包含 identities/family_links 建表 SQL 和授权矩阵。未创建或应用任何平台迁移计划、未写真实身份映射。需单独核实：

1. 在真实平台验证 Gateway-only ingress、绕过入口被拒绝；保留验证证据后才考虑更改入口开关。仅站点 private、健康检查或本地 401 都不足以证明。
2. identities.user_id 由真实可信 user.id 填入；核实 people 角色、A/B 分配和家属户关系。local-* 不能用于生产。映射配置不能由请求 body 自授予。
3. 在停旧写入端后，审计 `(household_id,patrol_date,slot)` 重复、历史异常和任务关联；人工保留审计证据，另行制定合并方案。不得直接执行旧草案里的 ALTER TABLE ADD CONSTRAINT。
4. 受限迁移支持创建新表时 UNIQUE；如需业务唯一约束，须另行设计旧表重建/迁移/切换并审查，不在本次应用。确定性主键方案仍须真实双实例测试。
5. 视真实 schema 审查普通索引：patrols(household_id,patrol_date,slot)、patrols(household_id,checked_at)、escalations(household_id,state)、escalations(patrol_id,state)、family_links(person_id)。本地 schema.sql 保持不变。
6. 获得可验证的分页契约后才能扩展大社区全集读取；不可仅加大 limit。真实通知集成、回执与故障恢复属于另外授权范围。

## 真实测试结果

以下为最终代码上的实际执行结果；全为本地无凭证内存/前端构建，无生产读写。两条 `dev/codex-acceptance-*.mjs` 由主会话提供，本次未修改或弱化。

| 命令 | 退出码 | 断言结果 |
| --- | --- | --- |
| npm run check:api | 0 | 原 22 项全部通过，0 失败 |
| npm run check:p1 | 0 | 新增 183 项通过，0 失败 |
| node dev/codex-acceptance-recurrence.mjs | 0 | 结案后再次 unmet 返回 200、state=red、两个事件均为 todo |
| node dev/codex-acceptance-report-race.mjs | 0 | 不同 report_id 并发首报仅 1 条开放 manual_followup、1 条开放 family_notice |
| npm run build | 0 | tsc --noEmit + Vite；136 modules，业务断言数不适用 |
| npm run check:function | 未运行 | pending：Get-Command 未找到 deno，functions/_qoder/backend.mjs 不存在；不编造退出码 |

最终 P1 套件计数：identity 32、state/handling 40、shared-db concurrency 13、bounded queries 13、Shanghai time 19、independent boundaries 45、replay/race regressions 21，共 183。连同原 22 项，共 205 项断言通过。独立套件失败时由 test-kit 设置非零退出码，聚合命令也检查失败总数。

调试过程中曾出现两类失败并被修正：早期 7 项测试使用旧的 user_id 形状、把 failed→done 当作禁止或假定未证实的 gt 分页；第二轮独立验收发现不同 `report_id` 并发首报重复建单，根因是把客户端 `report_id` 放进了事件主键。现已改为历史代际键+开放任务归并，并补上结案后再报、并发人工结案与再报、前端重试复用观察单的回归。最终结果取上表实测，不以中途失败掩盖当前状态。

## 隔离开发端口

为避开原预览可能仍占用的 5173/8000，dev fixture 支持 `DEV_API_PORT`（默认 18000），Vite 代理读取同一变量；`npm run dev`/`preview` 固定 `127.0.0.1:15173` 并启用 `strictPort`。未杀原进程、未向原预览写入、未启动长驻服务或浏览器。

未执行浏览器自动验收，登录/空户/跨日刷新 UI 的运行时交互仍待主会话；构建只能验证前端类型和打包。没有运行原 review-evidence.mjs 作为修复测试，因为它断言旧缺陷存在且无可信 actor；保持原证据不变，新增回归替代其修复验证用途。

原始证据完整性：`git hash-object` 与 `git rev-parse HEAD:<path>` 一致，`git diff --numstat -- REVIEW.md review-evidence.mjs` 无输出：

- REVIEW.md：`25c81568b2cd505ebbd3ffc318cda5333d7821cb`
- review-evidence.mjs：`c3a8ea3e02073035173a6596a44988340fba4ae9`

## 剩余 P2 与产品边界

- P2-1 上海日期与服务端过期保护已修复，并增加前端日界线重读；实际浏览器长驻/后台唤醒交互尚未验收。
- P2-2 真实日历校验已修复；当前明确只允许当日打卡。历史补录、未来排期和审批留痕仍未开放。
- P2-3 家属空户态及虚假“三步暂停/改约”承诺已修正；实际暂停/改约/撤回/恢复及绑定管理仍未实现，页面说明联系社区办理。没有声称已提供申请闭环。
- 没有实时推送、真实通知/送达回执、建档/授权/排班管理全链路。历史记录只展示最近 14 条，完整历史分页仍待实现。
- 审计目前沿用 note 追加人工处置、patrol 保存最近操作者；不是不可篡改的独立审计事件库，也不是巡查每次改动的完整版本日志。
- 请求体限制仍是读取后校验字节数；流式读取上限、统一运行时故障演练及前端错误边界等未作为本次 P1 扩展功能。

## 交给主会话 Codex 的独立验收方式

1. 仅在此隔离工作区核对 git diff，先读 REVIEW.md、P1-PLAN.md 和本报告；确认原证据哈希、当前分支和未提交状态。继承的 `.qoder/settings.local.json` 未作为产品改动处理，保存时请显式选择文件。
2. 重跑授权命令：`npm run check:api`、`npm run check:p1`、`node dev/codex-acceptance-recurrence.mjs`、`node dev/codex-acceptance-report-race.mjs`、`npm run build`；应为 22/183 项断言、两条独立验收 PASS 与构建退出码 0。可逐个 node 运行各 check-p1-*.mjs 检查独立退出状态。
3. 独立审查 production resolveActor 的信任边界、user.id 契约、服务端映射和网关关闭常量；不要用 dev 的 admin 默认值或伪造头证明生产认证通过。
4. 审查确定性主键算法及共享 DB 冲突回读、旧重复阻断、任务代际键与开放任务归并、结案后再报、观察单重放、暂停冻结；确认客户端 `report_id` 未成为任务数据库键；增加主会话独立用例，不只读本次测试结论。
5. 核对所有需要全集的查询都满界限失败，所有最近列表明确有限；核对 1000+ 历史/待办顺序与按户过滤。没有真实分页证据前不得将 partial 改为完成。
6. Function、真实双实例数据库、网关/Provider 绕过、迁移和通知验证仍 pending，当前授权不包含这些外部动作；不要为了验收伪造 SDK、打开入口、迁移或发布。

交接至此停止。不安排发布、自动后续任务或自动保存提交，等待主会话验收。
