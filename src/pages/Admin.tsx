import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  ACTION_LABEL,
  api,
  ESCALATION_STATE_LABEL,
  NOTIFICATION_LABEL,
  OUTCOME_LABEL,
  ROLE_LABEL,
  STATE_LABEL,
  TIER_LABEL,
  type HouseState,
  type Outcome,
  type TodoItem,
} from "../api";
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

function timeOf(value: string) {
  return new Date(value).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function Admin() {
  const board = useAsync(() => api.board(), []);
  const todos = useAsync(() => api.todos(), []);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [rowError, setRowError] = useState<Record<string, string>>({});

  async function resolve(item: TodoItem, resolution: "done" | "failed") {
    setBusy(item.id);
    setRowError(current => ({ ...current, [item.id]: "" }));
    try {
      await api.resolveEscalation(item.id, resolution, notes[item.id] ?? "");
      setNotes(current => ({ ...current, [item.id]: "" }));
      board.reload();
      todos.reload();
    } catch (cause) {
      setRowError(current => ({
        ...current,
        [item.id]: cause instanceof Error ? cause.message : String(cause),
      }));
    } finally {
      setBusy(null);
    }
  }

  const data = board.data;

  return (
    <div className="flex flex-col" style={{ gap: "calc(20px * var(--site-space))" }}>
      <div className="flex flex-col" style={{ gap: "calc(6px * var(--site-space))" }}>
        <h1 className="font-semibold tracking-tight" style={{ fontSize: "calc(1.5rem * var(--site-type))" }}>
          社区守护看板
        </h1>
        <p className="text-sm text-muted-foreground">
          {data
            ? `${data.date} · 在册 ${data.total} 户 · ${data.open_escalations} 条升级待闭环 · 查看者 ${ROLE_LABEL[data.viewer.role]}`
            : "读取中"}
        </p>
      </div>

      <DemoNotice />

      {board.error ? (
        <ErrorNotice message={board.error} status={board.errorStatus} onRetry={board.reload} />
      ) : board.loading || !data ? (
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
                五态在读取时推导：未解决高风险优先于漏巡，暂停户恒为灰色。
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
                    <TableHead>待办</TableHead>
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
                      <TableCell className="tabular-nums">
                        {household.open_issues > 0 ? household.open_issues : "—"}
                      </TableCell>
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

          <Card style={{ borderRadius: "var(--site-radius)" }}>
            <CardHeader>
              <CardTitle>人工待办</CardTitle>
              <CardDescription>
                处置只记录人工动作：完成不等于系统已发送通知，也不代表家属已经知情。
                待通知项需线下联系后由人标记完成，送达状态仍为未核验。
              </CardDescription>
            </CardHeader>
            <CardContent>
              {todos.error ? (
                <ErrorNotice message={todos.error} status={todos.errorStatus} onRetry={todos.reload} />
              ) : todos.loading || !todos.data ? (
                <LoadingRows rows={2} />
              ) : todos.data.items.length === 0 ? (
                <p className="text-sm text-muted-foreground">当前没有待处理或处置未完成的升级。</p>
              ) : (
                <ul className="flex flex-col" style={{ gap: "calc(14px * var(--site-space))" }}>
                  {todos.data.items.map(item => (
                    <li
                      key={item.id}
                      className="rounded-md border p-3"
                      style={{ borderColor: "var(--site-border)" }}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{item.place ?? "未知门牌"}</span>
                        <span className="text-sm text-muted-foreground">{item.elder_name ?? "—"}</span>
                        <span className="text-sm">{ACTION_LABEL[item.action] ?? item.action}</span>
                        <span className="text-xs text-muted-foreground">
                          {TIER_LABEL[item.tier] ?? `第 ${item.tier} 分钟`} · {timeOf(item.created_at)}
                        </span>
                        <Badge
                          variant="outline"
                          className="font-normal"
                          style={{
                            color:
                              item.state === "failed"
                                ? "var(--state-red)"
                                : "var(--state-yellow)",
                          }}
                        >
                          {ESCALATION_STATE_LABEL[item.state]}
                        </Badge>
                        {item.notification_status ? (
                          <Badge variant="secondary" className="font-normal">
                            {NOTIFICATION_LABEL[item.notification_status]}
                          </Badge>
                        ) : null}
                      </div>
                      {item.note ? (
                        <p className="mt-1 text-xs text-muted-foreground">{item.note}</p>
                      ) : null}

                      {item.consent_state === "active" && (item.state === "todo" || item.state === "failed") ? (
                        <div className="mt-2 flex flex-col" style={{ gap: "calc(8px * var(--site-space))" }}>
                          <Textarea
                            value={notes[item.id] ?? ""}
                            maxLength={200}
                            placeholder="人工处置备注（最多 200 字，可留空）"
                            onChange={event =>
                              setNotes(current => ({ ...current, [item.id]: event.target.value }))
                            }
                          />
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              size="sm"
                              disabled={busy === item.id}
                              onClick={() => resolve(item, "done")}
                            >
                              人工完成
                            </Button>
                            {item.state === "todo" ? <Button
                              size="sm"
                              variant="outline"
                              disabled={busy === item.id}
                              onClick={() => resolve(item, "failed")}
                            >
                              标记失败
                            </Button> : null}
                            <span className="text-xs text-muted-foreground">
                              标记失败后保持红色并留在待办。
                            </span>
                          </div>
                          {rowError[item.id] ? (
                            <p className="text-xs state-text-red">提交失败：{rowError[item.id]}</p>
                          ) : null}
                        </div>
                      ) : (
                        <p className="mt-2 text-xs text-muted-foreground">
                          该户已暂停或退出：仅保留历史待办，不继续催办或执行处置。
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
