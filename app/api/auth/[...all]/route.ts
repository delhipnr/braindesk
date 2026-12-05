import { auth } from "@/lib/auth";
import { audit, currentUser, fail } from "@/lib/access";
import { db } from "@/lib/db";
import { newToken } from "@/lib/mail";

// Allow-list: nothing else of the library is public (no sign-up, no username lookup).
const SIGN_IN = "/api/auth/sign-in/username";
const SIGN_OUT = "/api/auth/sign-out";
const WINDOW = "5 minutes";

async function allowed(key: string, limit: number) {
  const result = await db().query(
    `INSERT INTO login_throttle AS t (key, window_start, attempts) VALUES ($1, now(), 1)
     ON CONFLICT (key) DO UPDATE SET
       attempts = CASE WHEN t.window_start < now() - $2::interval THEN 1 ELSE t.attempts + 1 END,
       window_start = CASE WHEN t.window_start < now() - $2::interval THEN now() ELSE t.window_start END
     RETURNING attempts`,
    [key, WINDOW],
  );
  return result.rows[0].attempts <= limit;
}

export async function POST(request: Request) {
  const path = new URL(request.url).pathname;
  if (path === SIGN_OUT) {
    const user = await currentUser();
    const response = await auth().handler(request);
    if (user && response.ok) await audit(user.username, "logout");
    return response;
  }
  if (path !== SIGN_IN) return fail(404, "Not found");

  const body = await request.clone().json().catch(() => null);
  const name = String(body?.username ?? "").toLowerCase().slice(0, 30);
  if (!(await allowed(`user:${name}`, 5)) || !(await allowed("all", 50))) {
    return fail(429, "Too many attempts. Wait 5 minutes and try again.");
  }
  const response = await auth().handler(request);
  if (response.ok) await db().query("DELETE FROM login_throttle WHERE key = $1", [`user:${name}`]);
  await audit(name, response.ok ? "login" : "login.failed");
  if (!response.ok) return response;

  // Forced reset: drop the new session; hand out a recovery-only cookie instead.
  const flagged = (await db().query(`SELECT id FROM "user" WHERE username=$1 AND must_reset`, [name])).rows[0];
  if (!flagged) return response;
  await db().query(`DELETE FROM session WHERE "userId"=$1`, [flagged.id]);
  const token = await newToken(flagged.id, "recovery", 15);
  return Response.json({ recovery: true }, {
    headers: { "Set-Cookie": `bd_recovery=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=900` },
  });
}
