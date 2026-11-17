import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { api, ACTION_LABEL, OUTCOME_LABEL, TIER_LABEL, type Family as FamilyData } from "../api";
import { DemoNotice, ErrorNotice, LoadingRows, StateBadge, useAsync } from "../ui";
import { navigate } from "../router";

const CONSENT_LABEL: Record<string, string> = {
  active: "授权中",
  paused: "已暂停",
  withdrawn: "已退出",
};

function timeOf(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return `${date.getMonth() + 1}月${date.getDate()}日 ${date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  })}`;
}

export default function Family({ path }: { path: string }) {
  const board = useAsync(() => api.board(), []);
  const fromPath = path.split("/")[2] ?? "";
  const householdId = fromPath || board.data?.households[0]?.id || "";
  const detail = useAsync<FamilyData | null>(
    () => (householdId ? api.family(householdId) : Promise.resolve(null)),
    [householdId],
  );

  if (board.error) return <ErrorNotice message={board.error} onRetry={board.reload} />;
  if (board.loading || !board.data) return <LoadingRows rows={4} />;

  const { households } = board.data;

  return (
    <div className="flex flex-col" style={{ gap: "calc(20px * var(--site-space))" }}>
      <div className="flex flex-col" style={{ gap: "calc(6px * var(--site-space))" }}>
        <h1 className="font-semibold tracking-tight" style={{ fontSize: "calc(1.5rem * var(--site-type))" }}>
          家属视角：守护记录
        </h1>
        <p className="text-sm text-muted-foreground">
          看约定有没有达成、异常怎么被处置的，只展示结果与留痕，不推送任何推断性结论。
        </p>
      </div>

      <Tabs value={householdId} onValueChange={id => navigate(`/family/${id}`)}>
        <TabsList className="flex-wrap">
          {households.map(household => (
            <TabsTrigger key={household.id} value={household.id}>
              {household.place}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {detail.error ? (
        <ErrorNotice message={detail.error} onRetry={detail.reload} />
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
                  <p className="text-xs text-muted-foreground">
                    家属可随时申请暂停或改约，3 步内完成；暂停期间不巡、不推断、不催办。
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
                  <CardDescription>按升级矩阵逐级记录，谁做了什么可追溯</CardDescription>
                </CardHeader>
                <CardContent>
                  {detail.data!.escalations.length === 0 ? (
                    <p className="text-sm text-muted-foreground">这个守护户没有触发过升级。</p>
                  ) : (
                    <ul className="flex flex-col" style={{ gap: "calc(10px * var(--site-space))" }}>
                      {detail.data!.escalations.map(item => (
                        <li key={item.id} className="text-sm">
                          <p className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{TIER_LABEL[item.tier] ?? `第 ${item.tier} 分钟`}</span>
                            <span>{ACTION_LABEL[item.action] ?? item.action}</span>
                            <Badge
                              variant="outline"
                              className="font-normal"
                              style={{
                                color:
                                  item.state === "done"
                                    ? "var(--state-green)"
                                    : item.state === "todo"
                                      ? "var(--state-yellow)"
                                      : "var(--state-red)",
                              }}
                            >
                              {item.state === "done" ? "已完成" : item.state === "todo" ? "待处理" : "未接通"}
                            </Badge>
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {timeOf(item.created_at)}
                            {item.note ? ` · ${item.note}` : ""}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </div>
          );
        })()
      )}

      <DemoNotice />
    </div>
  );
}
