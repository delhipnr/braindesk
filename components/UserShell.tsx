import type { ReactNode } from "react";
import type { User } from "@/lib/access";
import { db } from "@/lib/db";
import { siteScope } from "@/lib/guard";
import { can, ROLES } from "@/lib/roles";
import AppShell from "./AppShell";
import SessionActions from "./SessionActions";
import SiteTree from "./SiteTree";
import { tree, type Node } from "@/lib/sites";

export default async function UserShell({ user, title, msg, children }: { user: User; title: string; msg?: string; children: ReactNode }) {
  const nav = [{ label: "My Desk", href: "/work" }, { label: "Work Queue", href: "/work?tab=unassigned" },
    { label: "Sites", href: "/sites" }, { label: "Inventory", href: "/inventory" }, { label: "Telemetry", href: "/telemetry" }, { label: "Models", href: "/models" }, { label: "Views", href: "/views" }];
  if (can(user.role, "work.write")) nav.push({ label: "Discovery", href: "/discovery" });
  if (can(user.role, "users.manage")) nav.push({ label: "Admin: Users", href: "/admin/users" },
    { label: "Access Requests", href: "/admin/requests" }, { label: "Lifecycle Versions", href: "/admin/lifecycle" }, { label: "Dev mail", href: "/admin/mail" });
  if (can(user.role, "integrations.manage")) nav.push({ label: "Orchestrators", href: "/admin/orchestrators" });
  if (can(user.role, "settings.manage")) nav.push({ label: "Settings & export", href: "/admin/settings" });
  if (can(user.role, "audit.read")) nav.push({ label: "Audit history", href: "/audit" });
  const pending = can(user.role, "users.manage")
    ? (await db().query("SELECT id, name FROM access_request WHERE status='pending' ORDER BY id LIMIT 5")).rows : [];
  const nodes = tree((await db().query("SELECT * FROM node ORDER BY name")).rows as Node[], await siteScope(user));
  return (
    <AppShell title={title} nav={nav}
      notifications={<>
        {pending.map((r) => <a key={r.id} href={`/admin/requests#request-${r.id}`}>Access request: {r.name}</a>)}
        <span>{user.name} · {ROLES[user.role]}</span><SessionActions />
      </>}
      side={<SiteTree nodes={nodes} manage={can(user.role, "sites.manage")} />}>
      <div className="panel">
        {msg && <p role="status" className="msg">{msg}</p>}
        {children}
      </div>
    </AppShell>
  );
}
