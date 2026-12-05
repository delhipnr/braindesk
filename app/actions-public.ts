"use server";

import { cookies } from "next/headers";
import { audit } from "@/lib/access";
import { hashPassword } from "@/lib/accounts.mjs";
import { db } from "@/lib/db";
import { back, text } from "@/lib/guard";
import { sha } from "@/lib/mail";
import { ROLES } from "@/lib/roles";

export async function requestAccess(form: FormData) {
  const [name, team, email, reason, level] = ["name", "team", "email", "reason", "level"].map((k) => text(form, k));
  if (!name || !team || !reason || !/^[^\s@]+@[^\s@]+$/.test(email) || !Object.hasOwn(ROLES, level)) back("/request-access", "Fill in every field.");
  // Same answer for a duplicate; cap the open queue.
  await db().query(`INSERT INTO access_request (name, team, email, reason, requested_level)
    SELECT $1,$2,$3,$4,$5 WHERE (SELECT count(*) FROM access_request WHERE status='pending') < 200 ON CONFLICT DO NOTHING`,
    [name, team, email.toLowerCase(), reason, level]);
  back("/request-access", "Request received. An administrator will review it.");
}

export async function setPassword(form: FormData) {
  const typed = text(form, "token", 100);
  const token = typed || ((await cookies()).get("bd_recovery")?.value ?? "");
  const password = String(form.get("password") ?? "");
  const here = typed ? `/reset?token=${encodeURIComponent(typed)}` : "/recovery";
  if (password.length < 12 || password.length > 128) back(here, "Password: 12-128 characters.");
  if (password !== String(form.get("repeat"))) back(here, "Passwords do not match.");
  const hash = await hashPassword(password);
  const client = await db().connect();
  let user;
  try {
    await client.query("BEGIN");
    const link = (await client.query(`UPDATE auth_link SET used_at=now() WHERE token_hash=$1 AND purpose IN ('activate','recovery')
      AND used_at IS NULL AND expires_at > now() RETURNING user_id`, [sha(token)])).rows[0];
    if (link) {
      user = (await client.query(`UPDATE "user" SET must_reset=false, "emailVerified"=true WHERE id=$1 RETURNING username`, [link.user_id])).rows[0];
      await client.query(`UPDATE account SET password=$2, "updatedAt"=now() WHERE "userId"=$1 AND "providerId"='credential'`, [link.user_id, hash]);
      await client.query(`DELETE FROM session WHERE "userId"=$1`, [link.user_id]);
      await client.query("UPDATE auth_link SET used_at=now() WHERE user_id=$1 AND used_at IS NULL", [link.user_id]);
    }
    await client.query("COMMIT");
  } finally {
    client.release();
  }
  if (!user) back("/", "That link is expired or already used. Ask your administrator.");
  await audit(user.username, "password.set");
  back("/", "Password saved. Sign in with it now.");
}

