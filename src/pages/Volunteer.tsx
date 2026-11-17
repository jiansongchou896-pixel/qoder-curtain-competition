import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, OUTCOME_LABEL, SLOT_LABEL, type Outcome, type Slot, type TaskItem } from "../api";
import { DemoNotice, ErrorNotice, LoadingRows, StateBadge, useAsync } from "../ui";

const OUTCOMES: Outcome[] = ["normal", "unclear", "unmet"];

export default function Volunteer() {
  const [slot, setSlot] = useState<Slot>(() =>
    new Date().getHours() < 15 ? "morning" : "evening",
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [rowError, setRowError] = useState<Record<string, string>>({});

  const { data, error, loading, reload } = useAsync(() => api.tasks(slot), [slot]);
  const date = data?.date ?? new Date().toISOString().slice(0, 10);

  async function checkin(item: TaskItem, outcome: Outcome) {
    setBusy(item.household_id);
    setRowError(current => ({ ...current, [item.household_id]: "" }));
    try {
      await api.checkin({
        household_id: item.household_id,
        date,
        slot,
        outcome,
        note: outcome === "unclear" ? "看不清，待同楼顺路复看" : null,
      });
      reload();
    } catch (cause) {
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
            {date} · 已记录 {done} / {data?.items.length ?? 0} 户。暂停授权的守护户不在任务列表内。
          </p>
        </div>
        <Tabs value={slot} onValueChange={value => setSlot(value as Slot)}>
          <TabsList>
            <TabsTrigger value="morning">早班</TabsTrigger>
            <TabsTrigger value="evening">晚班</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      <DemoNotice />

      {error ? (
        <ErrorNotice message={error} onRetry={reload} />
      ) : loading || !data ? (
        <LoadingRows rows={5} />
      ) : data.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">今天没有需要巡查的守护户。</p>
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
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {item.window_note} · 约定 {item.agreed_time} · A 角 {item.volunteer ?? "未排班"}
                  </p>
                  {item.checked_at ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {OUTCOME_LABEL[item.outcome as Outcome]}已记录于{" "}
                      {new Date(item.checked_at).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}
                    </p>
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
                        disabled={busy === item.household_id}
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

                {rowError[item.household_id] ? (
                  <p className="w-full text-xs state-text-red">提交失败：{rowError[item.household_id]}</p>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        提示：选「看不清」只会进入存疑复核，不会直接升级；是否上门、送医、报警由人决定。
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
