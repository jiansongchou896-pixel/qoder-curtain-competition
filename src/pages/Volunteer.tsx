import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  api,
  ApiError,
  OUTCOME_LABEL,
  SLOT_LABEL,
  STATE_LABEL,
  type Outcome,
  type Slot,
  type TaskItem,
} from "../api";
import { DemoNotice, ErrorNotice, LoadingRows, StateBadge, useAsync } from "../ui";

const OUTCOMES: Outcome[] = ["normal", "unclear", "unmet"];

export default function Volunteer() {
  const [slotChoice, setSlotChoice] = useState<Slot | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [rowError, setRowError] = useState<Record<string, string>>({});
  const [rowNotice, setRowNotice] = useState<Record<string, string>>({});
  // 同一意图失败后的重试沿用同一观察单；成功后清除，下一次点击才是新意图。
  const reportIds = useRef<Record<string, { outcome: Outcome; id: string }>>({});

  const { data, error, errorStatus, loading, reload } = useAsync(
    () => api.tasks(slotChoice ?? undefined),
    [slotChoice],
  );
  const slot = slotChoice ?? data?.slot ?? "morning";
  const date = data?.date ?? null;

  useEffect(() => {
    const clockKey = () => {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", hourCycle: "h23",
      }).formatToParts(new Date());
      const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
      return `${values.year}-${values.month}-${values.day}|${Number(values.hour) < 15 ? "morning" : "evening"}`;
    };
    let previous = clockKey();
    const timer = window.setInterval(() => {
      const current = clockKey();
      if (current !== previous) { previous = current; reload(); }
    }, 30000);
    const onFocus = () => { previous = clockKey(); reload(); };
    window.addEventListener("focus", onFocus);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", onFocus); };
  }, [reload]);

  async function checkin(item: TaskItem, outcome: Outcome) {
    if (!data) return;
    setBusy(item.household_id);
    setRowError(current => ({ ...current, [item.household_id]: "" }));
    setRowNotice(current => ({ ...current, [item.household_id]: "" }));
    const pending = reportIds.current[item.household_id];
    const reportId =
      pending?.outcome === outcome ? pending.id : crypto.randomUUID();
    reportIds.current[item.household_id] = { outcome, id: reportId };
    try {
      const result = await api.checkin({
        household_id: item.household_id,
        date: data.date,
        slot: data.slot,
        outcome,
        note: outcome === "unclear" ? "看不清，待同楼顺路复看" : null,
        report_id: reportId,
      });
      delete reportIds.current[item.household_id];
      const eventText =
        result.events.length > 0
          ? `，关联 ${result.events.length} 条人工待办`
          : "";
      setRowNotice(current => ({
        ...current,
        [item.household_id]: `已记录${OUTCOME_LABEL[outcome]}，当前状态 ${STATE_LABEL[result.state]}${eventText}`,
      }));
      reload();
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "date_not_today") reload();
      setRowError(current => ({
        ...current,
        [item.household_id]: cause instanceof Error ? cause.message : String(cause),
      }));
    } finally {
      setBusy(null);
    }
  }

  const done = data?.items.filter(item => item.outcome).length ?? 0;

  return (
    <div className="flex flex-col" style={{ gap: "calc(20px * var(--site-space))" }}>
      <div className="flex flex-wrap items-end justify-between" style={{ gap: "calc(12px * var(--site-space))" }}>
        <div className="flex flex-col" style={{ gap: "calc(6px * var(--site-space))" }}>
          <h1 className="text-2xl font-semibold tracking-tight" style={{ fontSize: "calc(1.5rem * var(--site-type))" }}>
            {SLOT_LABEL[slot]}巡楼任务
          </h1>
          <p className="text-sm text-muted-foreground">
            {date ? `上海业务日 ${date}` : "读取业务日期"} · 已记录 {done} / {data?.items.length ?? 0} 户。
            仅显示当前账号负责且授权中的守护户。
          </p>
        </div>
        <Tabs value={slot} onValueChange={value => setSlotChoice(value as Slot)}>
          <TabsList>
            <TabsTrigger value="morning">早班</TabsTrigger>
            <TabsTrigger value="evening">晚班</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      <DemoNotice />

      {error ? (
        <ErrorNotice message={error} status={errorStatus} onRetry={reload} />
      ) : loading || !data ? (
        <LoadingRows rows={5} />
      ) : data.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          当前账号没有可巡查的守护户：可能尚未分配守护户，或今日没有需要巡查的授权户。
          如需调整排班，请联系社区管理员。
        </p>
      ) : (
        <div className="flex flex-col" style={{ gap: "calc(10px * var(--site-space))" }}>
          {data.items.map(item => (
            <Card key={item.household_id} style={{ borderRadius: "var(--site-radius)" }}>
              <CardContent className="flex flex-wrap items-center justify-between" style={{ gap: "calc(12px * var(--site-space))" }}>
                <div className="min-w-52 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{item.place}</span>
                    <span className="text-sm text-muted-foreground">{item.elder_name}</span>
                    <StateBadge state={item.state} />
                    {item.open_issues > 0 ? (
                      <span className="text-xs state-text-orange">{item.open_issues} 条待办</span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {item.window_note} · 约定 {item.agreed_time} · 排班 {item.volunteer ?? "未排班"}
                  </p>
                  {item.checked_at ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {OUTCOME_LABEL[item.outcome as Outcome]}已记录于{" "}
                      {new Date(item.checked_at).toLocaleTimeString("zh-CN", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit" })}
                    </p>
                  ) : null}
                  {rowNotice[item.household_id] ? (
                    <p className="mt-1 text-xs state-text-green">{rowNotice[item.household_id]}</p>
                  ) : null}
                  {rowError[item.household_id] ? (
                    <p className="mt-1 text-xs state-text-red">提交失败：{rowError[item.household_id]}</p>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center" style={{ gap: "calc(6px * var(--site-space))" }}>
                  {OUTCOMES.map(outcome => {
                    const selected = item.outcome === outcome;
                    return (
                      <Button
                        key={outcome}
                        size="sm"
                        variant={selected ? "default" : "outline"}
                        disabled={busy === item.household_id || !date}
                        onClick={() => checkin(item, outcome)}
                        style={
                          selected
                            ? { background: `var(--state-${toneOf(outcome)})`, borderColor: `var(--state-${toneOf(outcome)})` }
                            : undefined
                        }
                      >
                        {OUTCOME_LABEL[outcome]}
                      </Button>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        记录按服务端返回的上海业务日提交，跨日会刷新任务；过期提交会被拒绝并重新读取。
        选「看不清」只进入人工复核，选「未达成」会生成人工跟进与待通知待办；系统不自动报警、不自动通知家属。
      </p>
    </div>
  );
}

// 三态到五态色的映射：正常→绿，看不清→橙，未达成→红。
function toneOf(outcome: Outcome) {
  if (outcome === "normal") return "green";
  if (outcome === "unclear") return "orange";
  return "red";
}
