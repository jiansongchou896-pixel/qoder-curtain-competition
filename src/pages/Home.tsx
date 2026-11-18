import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api, ROLE_LABEL, SLOT_LABEL } from "../api";
import { DemoNotice, ErrorNotice, LoadingRows, useAsync } from "../ui";
import { Link } from "../router";

export default function Home() {
  const { data, error, errorStatus, loading, reload } = useAsync(() => api.summary(), []);

  return (
    <div className="flex flex-col" style={{ gap: "calc(24px * var(--site-space))" }}>
      <div className="flex flex-col" style={{ gap: "calc(8px * var(--site-space))" }}>
        <h1
          className="font-semibold tracking-tight"
          style={{ fontSize: "calc(1.875rem * var(--site-type))" }}
        >
          窗帘之约：社区约定的平安守护
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          老人零设备、零学习成本，只做一件事：早上拉开、傍晚合上窗帘。
          系统只记录屋外结果、生成待办与留痕；是否联系家属、上门、送医、报警，一律由人决定。
        </p>
        <DemoNotice />
      </div>

      {error ? (
        <ErrorNotice message={error} status={errorStatus} onRetry={reload} />
      ) : loading || !data ? (
        <LoadingRows rows={3} />
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            当前以 <b>{ROLE_LABEL[data.role]}</b> 身份查看 · 上海业务日 {data.business_date} ·
            建议班次 {SLOT_LABEL[data.suggested_slot]}
          </p>
          <div
            className="grid sm:grid-cols-3"
            style={{ gap: "calc(16px * var(--site-space))" }}
          >
            {data.role !== "family" ? (
              <Link to="/volunteer" className="block h-full">
                <Card className="h-full transition-colors hover:bg-accent" style={{ borderRadius: "var(--site-radius)" }}>
                  <CardHeader>
                    <CardDescription>入口一 · 志愿者</CardDescription>
                    <CardTitle>{SLOT_LABEL[data.suggested_slot]}任务</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col" style={{ gap: "calc(10px * var(--site-space))" }}>
                    <p className="text-3xl font-semibold tabular-nums">
                      {data.pending}
                      <span className="ml-1 text-base font-normal text-muted-foreground">
                        / {data.active_count} 户待打卡
                      </span>
                    </p>
                    <p className="text-sm text-muted-foreground">
                      只列出当前账号负责的守护户，按楼栋路线逐户查看窗帘，三态记录：正常 / 看不清 / 未达成。
                    </p>
                    <span className="text-sm font-medium" style={{ color: "var(--site-accent)" }}>
                      开始巡楼 →
                    </span>
                  </CardContent>
                </Card>
              </Link>
            ) : null}

            {data.role === "admin" || data.role === "grid" ? (
              <Link to="/admin" className="block h-full">
                <Card className="h-full transition-colors hover:bg-accent" style={{ borderRadius: "var(--site-radius)" }}>
                  <CardHeader>
                    <CardDescription>入口二 · 社区管理员</CardDescription>
                    <CardTitle>守护看板</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col" style={{ gap: "calc(10px * var(--site-space))" }}>
                    <p className="text-3xl font-semibold tabular-nums">
                      {data.attention}
                      <span className="ml-1 text-base font-normal text-muted-foreground">户需人工确认</span>
                    </p>
                    <p className="text-sm text-muted-foreground">
                      在册 {data.household_count} 户，{data.open_escalations} 条升级待闭环；
                      处置只记录人工动作，不自动联系任何人。
                    </p>
                    <span className="text-sm font-medium" style={{ color: "var(--site-accent)" }}>
                      查看看板 →
                    </span>
                  </CardContent>
                </Card>
              </Link>
            ) : null}

            {data.role !== "volunteer" ? (
              <Link to="/family" className="block h-full">
                <Card className="h-full transition-colors hover:bg-accent" style={{ borderRadius: "var(--site-radius)" }}>
                  <CardHeader>
                    <CardDescription>入口三 · 家属</CardDescription>
                    <CardTitle>守护记录</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col" style={{ gap: "calc(10px * var(--site-space))" }}>
                    <p className="text-3xl font-semibold tabular-nums">
                      {data.household_count}
                      <span className="ml-1 text-base font-normal text-muted-foreground">户可查</span>
                    </p>
                    <p className="text-sm text-muted-foreground">
                      远程看约定达成与人工处置留痕，不推送推断结论；暂停期间不巡、不推断、不催办。
                    </p>
                    <span className="text-sm font-medium" style={{ color: "var(--site-accent)" }}>
                      查看记录 →
                    </span>
                  </CardContent>
                </Card>
              </Link>
            ) : null}
          </div>
        </>
      )}

      <p className="text-xs text-muted-foreground">
        红线：不装屋内摄像头与麦克风，不做跌倒检测与医疗诊断，不生成风险评分排行榜；
        进门、送医、报警一律保留人工闸门；系统不会自动发送家属通知。
      </p>
    </div>
  );
}
