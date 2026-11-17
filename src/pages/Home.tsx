import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api, SLOT_LABEL, STATE_LABEL, type HouseState } from "../api";
import { DemoNotice, ErrorNotice, LoadingRows, useAsync } from "../ui";
import { Link } from "../router";

const ORDER: HouseState[] = ["green", "yellow", "orange", "red", "grey"];

function currentSlot() {
  return new Date().getHours() < 15 ? "morning" : "evening";
}

export default function Home() {
  const slot = currentSlot();
  const { data, error, loading, reload } = useAsync(() => api.board(), []);

  const active = data?.households.filter(item => item.consent_state === "active") ?? [];
  const pending = active.filter(item => item[slot] === null).length;
  const attention = active.filter(item => item.state === "orange" || item.state === "red").length;

  return (
    <div className="flex flex-col" style={{ gap: "calc(24px * var(--site-space))" }}>
      <div className="flex flex-col" style={{ gap: "calc(8px * var(--site-space))" }}>
        <h1
          className="font-semibold tracking-tight"
          style={{ fontSize: "calc(1.875rem * var(--site-type))" }}
        >
          窗帘之约：社区约定的流程自动驾驶
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          老人零设备、零学习成本，只做一件事：早上拉开、傍晚合上窗帘。
          系统只处理屋外结果信号与处置流程，把「无事不扰、有事必达」做成可以交给社区运转的产品。
        </p>
        <DemoNotice />
      </div>

      {error ? (
        <ErrorNotice message={error} onRetry={reload} />
      ) : loading || !data ? (
        <LoadingRows rows={3} />
      ) : (
        <div
          className="grid sm:grid-cols-3"
          style={{ gap: "calc(16px * var(--site-space))" }}
        >
          <Link to="/volunteer" className="block h-full">
            <Card className="h-full transition-colors hover:bg-accent" style={{ borderRadius: "var(--site-radius)" }}>
              <CardHeader>
                <CardDescription>入口一 · 志愿者</CardDescription>
                <CardTitle>{SLOT_LABEL[slot]}任务</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col" style={{ gap: "calc(10px * var(--site-space))" }}>
                <p className="text-3xl font-semibold tabular-nums">
                  {pending}
                  <span className="ml-1 text-base font-normal text-muted-foreground">
                    / {active.length} 户待打卡
                  </span>
                </p>
                <p className="text-sm text-muted-foreground">
                  按楼栋路线逐户查看窗帘，三态记录：正常 / 看不清 / 未达成。
                </p>
                <span className="text-sm font-medium" style={{ color: "var(--site-accent)" }}>
                  开始巡楼 →
                </span>
              </CardContent>
            </Card>
          </Link>

          <Link to="/admin" className="block h-full">
            <Card className="h-full transition-colors hover:bg-accent" style={{ borderRadius: "var(--site-radius)" }}>
              <CardHeader>
                <CardDescription>入口二 · 社区管理员</CardDescription>
                <CardTitle>守护看板</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col" style={{ gap: "calc(10px * var(--site-space))" }}>
                <div className="flex flex-wrap items-center" style={{ gap: "calc(10px * var(--site-space))" }}>
                  {ORDER.map(state => (
                    <span key={state} className="flex items-center gap-1.5 text-sm">
                      <span className={`state-dot state-${state}`} aria-hidden />
                      {STATE_LABEL[state]}
                      <b className="tabular-nums">{data.counts[state]}</b>
                    </span>
                  ))}
                </div>
                <p className="text-sm text-muted-foreground">
                  {data.total} 户在册，{attention} 户需人工确认，{data.open_escalations} 条升级待闭环。
                </p>
                <span className="text-sm font-medium" style={{ color: "var(--site-accent)" }}>
                  查看看板 →
                </span>
              </CardContent>
            </Card>
          </Link>

          <Link to="/family" className="block h-full">
            <Card className="h-full transition-colors hover:bg-accent" style={{ borderRadius: "var(--site-radius)" }}>
              <CardHeader>
                <CardDescription>入口三 · 家属</CardDescription>
                <CardTitle>守护记录</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col" style={{ gap: "calc(10px * var(--site-space))" }}>
                <p className="text-3xl font-semibold tabular-nums">
                  {data.total}
                  <span className="ml-1 text-base font-normal text-muted-foreground">户可查</span>
                </p>
                <p className="text-sm text-muted-foreground">
                  远程看约定达成与处置留痕，不推送推断结论；暂停期间不巡、不推断、不催办。
                </p>
                <span className="text-sm font-medium" style={{ color: "var(--site-accent)" }}>
                  查看记录 →
                </span>
              </CardContent>
            </Card>
          </Link>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        红线：不装屋内摄像头与麦克风，不做跌倒检测与医疗诊断，不生成风险评分排行榜；
        进门、送医、报警一律保留人工闸门。
      </p>
    </div>
  );
}
