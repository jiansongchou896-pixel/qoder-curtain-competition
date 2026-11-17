import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api, OUTCOME_LABEL, STATE_LABEL, type HouseState, type Outcome } from "../api";
import { DemoNotice, ErrorNotice, LoadingRows, StateBadge, useAsync } from "../ui";

const ORDER: HouseState[] = ["green", "yellow", "orange", "red", "grey"];

const CONSENT_LABEL: Record<string, string> = {
  active: "授权中",
  paused: "已暂停",
  withdrawn: "已退出",
};

function SlotCell({ outcome }: { outcome: Outcome | null }) {
  if (!outcome) return <span className="text-muted-foreground">待巡</span>;
  const tone = outcome === "normal" ? "green" : outcome === "unclear" ? "orange" : "red";
  return <span className={`state-text-${tone}`}>{OUTCOME_LABEL[outcome]}</span>;
}

export default function Admin() {
  const { data, error, loading, reload } = useAsync(() => api.board(), []);

  return (
    <div className="flex flex-col" style={{ gap: "calc(20px * var(--site-space))" }}>
      <div className="flex flex-col" style={{ gap: "calc(6px * var(--site-space))" }}>
        <h1 className="font-semibold tracking-tight" style={{ fontSize: "calc(1.5rem * var(--site-type))" }}>
          社区守护看板
        </h1>
        <p className="text-sm text-muted-foreground">
          {data ? `${data.date} · 在册 ${data.total} 户 · ${data.open_escalations} 条升级待闭环` : "读取中"}
        </p>
      </div>

      {error ? (
        <ErrorNotice message={error} onRetry={reload} />
      ) : loading || !data ? (
        <LoadingRows rows={4} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {ORDER.map(state => (
              <Card key={state} style={{ borderRadius: "var(--site-radius)" }}>
                <CardContent className="flex flex-col gap-1">
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span className={`state-dot state-${state}`} aria-hidden />
                    {STATE_LABEL[state]}
                  </span>
                  <span className="text-2xl font-semibold tabular-nums">{data.counts[state]}</span>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card style={{ borderRadius: "var(--site-radius)" }}>
            <CardHeader>
              <CardTitle>守护户</CardTitle>
              <CardDescription>
                看板只展示屋外信号与流程状态，不展示任何屋内采集数据与健康标签。
              </CardDescription>
            </CardHeader>
            <CardContent className="px-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>门牌</TableHead>
                    <TableHead>守护户</TableHead>
                    <TableHead>约定</TableHead>
                    <TableHead>今晨</TableHead>
                    <TableHead>今晚</TableHead>
                    <TableHead>状态</TableHead>
                    <TableHead>授权</TableHead>
                    <TableHead>A / B 角</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.households.map(household => (
                    <TableRow key={household.id}>
                      <TableCell className="font-medium">{household.place}</TableCell>
                      <TableCell>{household.elder_name}</TableCell>
                      <TableCell className="tabular-nums text-muted-foreground">
                        {household.open_time} / {household.close_time}
                      </TableCell>
                      <TableCell><SlotCell outcome={household.morning} /></TableCell>
                      <TableCell><SlotCell outcome={household.evening} /></TableCell>
                      <TableCell><StateBadge state={household.state} /></TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="font-normal">
                          {CONSENT_LABEL[household.consent_state] ?? household.consent_state}
                        </Badge>
                        {household.pause_reason ? (
                          <span className="ml-2 text-xs text-muted-foreground">{household.pause_reason}</span>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {household.volunteer_a ?? "—"} / {household.volunteer_b ?? "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <DemoNotice />
        </>
      )}
    </div>
  );
}
