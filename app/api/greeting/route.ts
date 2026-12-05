import { db } from "@/lib/db";
import { fail, sameOrigin } from "@/lib/access";
import { deviceTokens, hashToken } from "@/lib/device";

// Answers only for an account this browser already holds a token for. Grants nothing.
export async function POST(request: Request) {
  if (!sameOrigin(request)) return fail(403, "Cross-site request refused");
  const body = await request.json().catch(() => null);
  const tokens = await deviceTokens();
  let greeting = null;
  if (tokens.length && typeof body?.username === "string") {
    const found = await db().query(
      `SELECT u.name, u.role FROM device_token d JOIN "user" u ON u.id = d.user_id
       WHERE d.token_hash = ANY($1) AND d.revoked_at IS NULL AND u.username = $2`,
      [tokens.map(hashToken), body.username.toLowerCase()],
    );
    greeting = found.rows[0] ?? null;
  }
  return Response.json({ greeting }, { headers: { "Cache-Control": "no-store" } });
}
