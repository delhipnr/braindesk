import "server-only";
import { headers } from "next/headers";
import { auth } from "./auth";
import { db } from "./db";
import { can, type Action, type Role } from "./roles";

export type User = { id: string; name: string; username: string; role: Role };

export async function currentUser(): Promise<User | null> {
  const session = await auth().api.getSession({ headers: await headers() });
  if (!session) return null;
  const { id, name, username, role } = session.user as unknown as User;
  if ((await db().query(`SELECT 1 FROM "user" WHERE id=$1 AND must_reset`, [id])).rowCount) return null;
  return { id, name, username, role };
}

export const fail = (status: number, error: string) => Response.json({ error }, { status });

export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  return !!origin && URL.canParse(origin) && new URL(origin).host === request.headers.get("host");
}

// Every protected API route starts here. Returns the user, or the refusal to send back.
export async function requireApi(request: Request, action: Action): Promise<User | Response> {
  if (request.method !== "GET" && !sameOrigin(request)) return fail(403, "Cross-site request refused");
  const user = await currentUser();
  if (!user) return fail(401, "Sign in first");
  if (!can(user.role, action)) {
    await audit(user.username, "access.denied", action);
    return fail(403, "Your role does not allow this");
  }
  return user;
}

export async function audit(actor: string, action: string, detail = "") {
  await db().query("INSERT INTO audit_log (actor, action, detail) VALUES ($1,$2,$3)", [actor, action, detail]);
}
