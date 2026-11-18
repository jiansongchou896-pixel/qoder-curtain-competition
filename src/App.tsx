import type { ReactNode } from "react";
import { Link, navigate, usePath } from "./router";
import { api, ROLE_LABEL, type Role } from "./api";
import { loginHref, useAsync } from "./ui";
import Home from "./pages/Home";
import Volunteer from "./pages/Volunteer";
import Admin from "./pages/Admin";
import Family from "./pages/Family";

type NavItem = { to: string; label: string; roles: Role[] | null };

const NAV: NavItem[] = [
  { to: "/", label: "首页", roles: null },
  { to: "/volunteer", label: "志愿者", roles: ["volunteer", "admin", "grid"] },
  { to: "/admin", label: "社区看板", roles: ["admin", "grid"] },
  { to: "/family", label: "家属", roles: ["family", "admin", "grid"] },
];

export default function App() {
  const path = usePath();
  const session = useAsync(() => api.me(), []);
  const role = session.data?.role ?? null;

  let page: ReactNode = null;
  let crashed: string | null = null;
  try {
    if (path === "/volunteer") page = <Volunteer />;
    else if (path === "/admin") page = <Admin />;
    else if (path.startsWith("/family")) page = <Family path={path} />;
    else page = <Home />;
  } catch (error) {
    crashed = error instanceof Error ? error.message : String(error);
  }

  return (
    <div className="min-h-dvh" style={{ background: "var(--site-bg)", color: "var(--site-fg)" }}>
      <header className="curtain-band border-b" style={{ borderColor: "var(--site-border)" }}>
        <div
          className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-3 px-6 py-4"
          style={{ gap: "calc(12px * var(--site-space))" }}
        >
          <Link to="/" className="flex items-baseline gap-2">
            <span className="text-lg font-semibold tracking-tight" style={{ fontSize: "calc(1.125rem * var(--site-type))" }}>
              窗帘之约
            </span>
            <span className="text-xs text-muted-foreground">社区非侵入平安守护</span>
          </Link>
          <nav className="ml-auto flex flex-wrap items-center" style={{ gap: "calc(4px * var(--site-space))" }}>
            {NAV.filter(item => !role || !item.roles || item.roles.includes(role)).map(item => {
              const active = item.to === "/" ? path === "/" : path.startsWith(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className="rounded-md px-3 py-1.5 text-sm"
                  style={{
                    background: active ? "var(--site-surface)" : "transparent",
                    color: active ? "var(--site-fg)" : "var(--site-muted)",
                    borderRadius: "var(--site-radius)",
                  }}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
          <span className="text-xs text-muted-foreground">
            {session.data
              ? `${session.data.display_name} · ${ROLE_LABEL[session.data.role]}`
              : session.errorStatus === 401
                ? <a href={loginHref()} className="underline underline-offset-4">未登录 · 登录</a>
                : session.error
                  ? "身份不可用"
                  : "身份读取中"}
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl px-6 py-8">
        {crashed ? (
          <div className="text-sm state-text-red">
            页面渲染出错：{crashed}
            <button
              type="button"
              className="ml-3 underline underline-offset-4"
              onClick={() => navigate("/")}
            >
              回首页
            </button>
          </div>
        ) : (
          page
        )}
      </main>

      <footer
        className="mx-auto max-w-5xl border-t px-6 py-6 text-xs text-muted-foreground"
        style={{ borderColor: "var(--site-border)" }}
      >
        AI 负责确定性、及时性和记录；人负责善意、判断和进门；老人保留说不的权利。
      </footer>
    </div>
  );
}
