import type { ReactNode } from "react";
import AppShell from "./AppShell";

export default function Public({ title, msg, children }: { title: string; msg?: string; children: ReactNode }) {
  return (
    <AppShell title={title} nav={[{ label: "Sign in", href: "/" }, { label: "Request access", href: "/request-access" }]}
      notifications={<span>Sign in to see notifications</span>}
      side={<p className="note">Your sites and work appear here after sign-in.</p>}>
      <div className="public">
        {msg && <p role="status" className="msg">{msg}</p>}
        {children}
      </div>
    </AppShell>
  );
}
