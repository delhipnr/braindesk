import "server-only";
import type { User } from "./access";
import { db } from "./db";
import { siteScope } from "./guard";
import { now, TZ } from "./rules.mjs";

export type Item = {
  id: number; title: string; kind: string; source: string; site_id: number | null; site: string | null; device: string | null;
  device_id: number | null; owner_id: string | null; owner: string | null; status: string; next_action: string | null; due_at: Date | null; impact: string | null;
  parent_id: number | null; resolution: string | null; resolved_by: string | null; resolved_at: Date | null; event_key: string | null;
  custom: Record<string, string>; created_by: string; created_at: Date;
};

// Items without a site are visible to everyone signed in; site items follow site scope.
export async function visibleItems(user: User): Promise<Item[]> {
  const allowed = await siteScope(user);
  const rows = (await db().query(`SELECT w.*, s.name AS site, d.hostname AS device, u.name AS owner FROM work_item w
    LEFT JOIN node s ON s.id=w.site_id LEFT JOIN device d ON d.id=w.device_id LEFT JOIN "user" u ON u.id=w.owner_id
    ORDER BY w.id DESC LIMIT 2000`)).rows as Item[];
  // Lifecycle and discovery tasks have no single site: name the affected sites this user may see.
  const affected = (await db().query(`
    SELECT w.id, n.id AS site_id, n.name FROM work_item w
    JOIN work_device wd ON wd.item_id=w.id JOIN device d ON d.id=wd.device_id JOIN node n ON n.id=d.site_id
    UNION SELECT w.id, n.id, n.name FROM work_item w
    JOIN release r ON w.event_key LIKE 'eoe:' || r.id || ':%'
    JOIN device d ON (d.vendor, d.family, d.os, d.version) = (r.vendor, r.family, r.os, r.version) JOIN node n ON n.id=d.site_id
    ORDER BY 3`)).rows;
  for (const row of rows) {
    if (row.site_id === null) row.site = affected.filter((a) => a.id === row.id && allowed.has(a.site_id)).map((a) => a.name).join(", ") || null;
  }
  return rows.filter((r) => r.site_id === null || allowed.has(r.site_id));
}

const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
export const overdue = (i: Item) => i.status === "open" && !!i.due_at && i.due_at < now();

export function followUpReasons(i: Item): string[] {
  if (i.status !== "open") return [];
  if (i.kind !== "task") return i.next_action ? [] : ["No next action"];
  return [...(i.owner_id ? [] : ["No owner"]), ...(i.due_at ? [] : ["No due time"])];
}

export const TABS: Record<string, { label: string; why: (i: Item, user: User) => string }> = {
  my: { label: "My Work", why: (i, u) => (i.status === "open" && i.owner_id === u.id ? "You own it" : "") },
  unassigned: { label: "Unassigned", why: (i) => (i.status === "open" && !i.owner_id ? "No owner" : "") },
  today: { label: "Due Today", why: (i) => (i.status === "open" && i.due_at && day(i.due_at) === day(now()) ? "Due today" : "") },
  overdue: { label: "Overdue", why: (i) => (overdue(i) ? `Was due ${i.due_at!.toLocaleString()}` : "") },
  followup: { label: "Needs Follow-up", why: (i) => followUpReasons(i).join(", ") },
  all: { label: "All", why: (i) => i.status },
};
