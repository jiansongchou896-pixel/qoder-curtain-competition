import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import {
  ACTION_LABEL,
  api,
  ESCALATION_STATE_LABEL,
  NOTIFICATION_LABEL,
  OUTCOME_LABEL,
  TIER_LABEL,
  type Family as FamilyData,
} from "../api";
import { DemoNotice, ErrorNotice, LoadingRows, StateBadge, useAsync } from "../ui";
import { navigate } from "../router";

const CONSENT_LABEL: Record<string, string> = {
  active: "授权中",
  paused: "已暂停",
  withdrawn: "已退出",
};

function timeOf(value: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function Family({ path }: { path: string }) {
  const households = useAsync(() => api.familyHouseholds(), []);
  const fromPath = path.split("/")[2] ?? "";
  const householdId = fromPath || households.data?.items[0]?.id || "";
  const detail = useAsync<FamilyData | null>(
    () => (householdId ? api.family(householdId) : Promise.resolve(null)),
    [householdId],
  );

  if (households.error) {
    return <ErrorNotice message={households.error} status={households.errorStatus} onRetry={households.reload} />;
  }
  if (households.loading || !households.data) return <LoadingRows rows={4} />;

  const items = households.data.items;

  return (
    <div className="flex flex-col" style={{ gap: "calc(20px * var(--site-space))" }}>
      <div className="flex flex-col" style={{ gap: "calc(6px * var(--site-space))" }}>
        <h1 className="font-semibold tracking-tight" style={{ fontSize: "calc(1.5rem * var(--site-type))" }}>
          家属视角：守护记录
        </h1>
        <p className="text-sm text-muted-foreground">
          上海业务日 {households.data.business_date} · 只展示当前账号已绑定守护户的巡查结果与人工处置留痕，
          不推送任何推断性结论，也不会自动发送通知。
        </p>
      </div>

      {items.length === 0 ? (
        <Card style={{ borderRadius: "var(--site-radius)" }}>
          <CardHeader>
            <CardTitle>尚无绑定守护户</CardTitle>
            <CardDescription>
              当前账号没有绑定任何守护户，因此看不到巡查记录。如需绑定或调整关系，请联系社区工作人员办理。
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <>
          <Tabs value={householdId} onValueChange={id => navigate(`/family/${id}`)}>
            <TabsList className="flex-wrap">
              {items.map(household => (
                <TabsTrigger key={household.id} value={household.id}>
                  {household.place}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          {detail.error ? (
            <ErrorNotice message={detail.error} status={detail.errorStatus} onRetry={detail.reload} />
          ) : detail.loading || !detail.data ? (
            <LoadingRows rows={3} />
          ) : (
            (() => {
              const household = detail.data!.household;
              return (
                <div className="grid gap-4 lg:grid-cols-3">
                  <Card style={{ borderRadius: "var(--site-radius)" }}>
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2">
                        {household.elder_name}
                        <StateBadge state={household.state} />
                      </CardTitle>
                      <CardDescription>
                        {household.place} · {household.window_note}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-col text-sm" style={{ gap: "calc(8px * var(--site-space))" }}>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">约定时间</span>
                        <span className="tabular-nums">早 {household.open_time} / 晚 {household.close_time}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">授权状态</span>
                        <Badge variant="secondary" className="font-normal">
                          {CONSENT_LABEL[household.consent_state] ?? household.consent_state}
                        </Badge>
                      </div>
                      {household.pause_reason ? (
                        <p className="rounded-md bg-secondary p-3 text-xs">
                          暂停说明：{household.pause_reason}
                        </p>
                      ) : null}
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">对口志愿者</span>
                        <span>{household.volunteer_a ?? "暂未排班"}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">未闭环待办</span>
                        <span className="tabular-nums">{household.open_issues}</span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        当前不能在家属页直接暂停或改约。如需办理，请联系社区工作人员；
                        暂停期间不巡、不推断、不催办。
                      </p>
                    </CardContent>
                  </Card>

                  <Card style={{ borderRadius: "var(--site-radius)" }}>
                    <CardHeader>
                      <CardTitle>巡查记录</CardTitle>
                      <CardDescription>最近 {detail.data!.patrols.length} 次早晚巡看结果</CardDescription>
                    </CardHeader>
                    <CardContent>
                      {detail.data!.patrols.length === 0 ? (
                        <p className="text-sm text-muted-foreground">还没有巡查记录。</p>
                      ) : (
                        <ul className="flex flex-col" style={{ gap: "calc(10px * var(--site-space))" }}>
                          {detail.data!.patrols.map(patrol => {
                            const tone =
                              patrol.outcome === "normal" ? "green" : patrol.outcome === "unclear" ? "orange" : "red";
                            return (
                              <li key={patrol.id} className="flex items-start gap-3 text-sm">
                                <span className={`state-dot state-${tone} mt-1.5`} aria-hidden />
                                <div>
                                  <p>
                                    <span className="tabular-nums">{patrol.patrol_date}</span> ·{" "}
                                    {patrol.slot === "morning" ? "早班" : "晚班"} ·{" "}
                                    <span className={`state-text-${tone}`}>{OUTCOME_LABEL[patrol.outcome]}</span>
                                  </p>
                                  <p className="text-xs text-muted-foreground">
                                    {timeOf(patrol.checked_at)}
                                    {patrol.note ? ` · ${patrol.note}` : ""}
                                  </p>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </CardContent>
                  </Card>

                  <Card style={{ borderRadius: "var(--site-radius)" }}>
                    <CardHeader>
                      <CardTitle>处置留痕</CardTitle>
                      <CardDescription>只记录人工处置动作与备注，谁做了什么可追溯</CardDescription>
                    </CardHeader>
                    <CardContent>
                      {detail.data!.escalations.length === 0 ? (
                        <p className="text-sm text-muted-foreground">这个守护户当前没有待办或历史处置。</p>
                      ) : (
                        <ul className="flex flex-col" style={{ gap: "calc(10px * var(--site-space))" }}>
                          {detail.data!.escalations.map(item => {
                            const tone =
                              item.state === "done"
                                ? "green"
                                : item.state === "todo"
                                  ? "yellow"
                                  : "red";
                            return (
                              <li key={item.id} className="text-sm">
                                <p className="flex flex-wrap items-center gap-2">
                                  <span className="font-medium">{TIER_LABEL[item.tier] ?? `第 ${item.tier} 分钟`}</span>
                                  <span>{ACTION_LABEL[item.action] ?? item.action}</span>
                                  <Badge
                                    variant="outline"
                                    className="font-normal"
                                    style={{ color: `var(--state-${tone})` }}
                                  >
                                    {ESCALATION_STATE_LABEL[item.state]}
                                  </Badge>
                                  {item.notification_status ? (
                                    <Badge variant="secondary" className="font-normal">
                                      {NOTIFICATION_LABEL[item.notification_status]}
                                    </Badge>
                                  ) : null}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  {timeOf(item.created_at)}
                                  {item.note ? ` · ${item.note}` : ""}
                                </p>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </CardContent>
                  </Card>
                </div>
              );
            })()
          )}
        </>
      )}

      <DemoNotice />
    </div>
  );
}
