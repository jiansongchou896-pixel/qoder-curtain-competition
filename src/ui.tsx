import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, STATE_LABEL, type HouseState } from "./api";

export type Async<T> = {
  data: T | null;
  error: string | null;
  errorStatus: number | null;
  loading: boolean;
  reload: () => void;
};

export function useAsync<T>(loader: () => Promise<T>, deps: unknown[]): Async<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce(value => value + 1), []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setErrorStatus(null);
    loader()
      .then(result => {
        if (active) setData(result);
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setError(cause instanceof Error ? cause.message : String(cause));
        setErrorStatus(cause instanceof ApiError ? cause.status : null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);

  return { data, error, errorStatus, loading, reload };
}

export function loginHref() {
  const returnPath = window.location.pathname + window.location.search;
  return `/__qoder_auth/start?return_path=${encodeURIComponent(returnPath)}`;
}

export function StateBadge({ state }: { state: HouseState }) {
  return (
    <Badge
      variant="outline"
      className="gap-1.5 rounded-full bg-transparent font-normal"
      style={{ borderColor: `var(--state-${state})`, color: `var(--state-${state})` }}
    >
      <span className={`state-dot state-${state}`} aria-hidden />
      {STATE_LABEL[state]}
    </Badge>
  );
}

export function ErrorNotice({
  message,
  status,
  onRetry,
}: {
  message: string;
  status?: number | null;
  onRetry: () => void;
}) {
  if (status === 401) {
    return (
      <Alert>
        <AlertTitle>需要登录</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center gap-3">
          <span>{message}</span>
          <a href={loginHref()} className="font-medium underline underline-offset-4">
            使用 Qoder 账号登录
          </a>
        </AlertDescription>
      </Alert>
    );
  }
  if (status === 403) {
    return (
      <Alert>
        <AlertTitle>无访问权限</AlertTitle>
        <AlertDescription>{message}</AlertDescription>
      </Alert>
    );
  }
  return (
    <Alert variant="destructive">
      <AlertTitle>{status === 503 ? "服务暂不可用" : "数据读取失败"}</AlertTitle>
      <AlertDescription className="flex flex-wrap items-center gap-3">
        <span>{message}</span>
        <button
          type="button"
          onClick={onRetry}
          className="underline underline-offset-4 font-medium"
        >
          重试
        </button>
      </AlertDescription>
    </Alert>
  );
}

export function LoadingRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-3">
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="h-16 w-full" style={{ borderRadius: "var(--site-radius)" }} />
      ))}
    </div>
  );
}

export function DemoNotice() {
  return (
    <p className="text-xs text-muted-foreground">
      演示数据全部为虚构样例，姓名、门牌与联系方式均非真实居民信息。
    </p>
  );
}
