import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { currentUser, fail, sameOrigin } from "@/lib/access";
import { deviceTokens, hashToken, saveDeviceTokens } from "@/lib/device";

// Revoke this browser's tokens for one account; returns the tokens to keep.
async function forget(username: string) {
  const tokens = await deviceTokens();
  const revoked = await db().query(
    `UPDATE device_token d SET revoked_at = now() FROM "user" u
     WHERE u.id = d.user_id AND u.username = $1 AND d.token_hash = ANY($2) RETURNING d.token_hash`,
    [username.toLowerCase(), tokens.map(hashToken)],
  );
  const gone = new Set(revoked.rows.map((r) => r.token_hash));
  return tokens.filter((t) => !gone.has(hashToken(t)));
}

// Remember the signed-in account on this device (opt-in).
export async function POST(request: Request) {
  if (!sameOrigin(request)) return fail(403, "Cross-site request refused");
  const user = await currentUser();
  if (!user) return fail(401, "Sign in first");
  const rest = await forget(user.username);
  const token = randomBytes(32).toString("base64url");
  await db().query("INSERT INTO device_token (token_hash, user_id) VALUES ($1,$2)", [hashToken(token), user.id]);
  await saveDeviceTokens([token, ...rest]);
  return Response.json({ ok: true });
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return fail(403, "Cross-site request refused");
  const body = await request.json().catch(() => null);
  const username = body?.username ?? (await currentUser())?.username;
  if (typeof username === "string") await saveDeviceTokens(await forget(username));
  return Response.json({ ok: true });
}
