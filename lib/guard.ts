import "server-only";
import { redirect } from "next/navigation";
import { audit, currentUser, type User } from "./access";
import { db } from "./db";
import { can, isPrivileged, type Action } from "./roles";

// Pages and server actions: signed in, and allowed. Server actions are origin-checked by Next.js.
export async function guard(action?: Action): Promise<User> {
  const user = await currentUser();
  if (!user) redirect("/");
  if (action && !can(user.role, action)) {
    await audit(user.username, "access.denied", action);
    redirect("/?msg=" + encodeURIComponent("Your role does not allow that."));
  }
  return user;
}

// Site ids this user may see. No assignment means all sites.
export async function siteScope(user: User): Promise<Set<number>> {
  const result = await db().query(
    `WITH RECURSIVE mine AS (
       SELECT node_id AS id FROM user_scope WHERE user_id = $1 AND $2
       UNION SELECT n.id FROM node n JOIN mine m ON n.parent_id = m.id)
     SELECT id FROM node WHERE type = 'site' AND (NOT $2 OR NOT EXISTS (SELECT 1 FROM user_scope WHERE user_id = $1)
       OR id IN (SELECT id FROM mine))`,
    [user.id, !isPrivileged(user.role)]);
  return new Set(result.rows.map((r) => r.id));
}

export const back = (path: string, msg: string): never =>
  redirect(`${path}${path.includes("?") ? "&" : "?"}msg=${encodeURIComponent(msg)}`);

export const text = (form: FormData, name: string, max = 500) => String(form.get(name) ?? "").trim().slice(0, max);
export const num = (form: FormData, name: string) => Number(form.get(name)) || null;
