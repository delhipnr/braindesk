"use server";

import { randomBytes } from "node:crypto";
import { audit } from "@/lib/access";
import { hashPassword, insertAccount } from "@/lib/accounts.mjs";
import { db } from "@/lib/db";
import { back, guard, num, text } from "@/lib/guard";
import { sendLink } from "@/lib/mail";
import { can, isPrivileged, ROLES } from "@/lib/roles";

const PAGE = "/admin/requests";

export async function decideRequest(form: FormData) {
  const admin = await guard("users.manage");
  const id = num(form, "id");
  const approve = form.get("decision") === "approve";
  const role = text(form, "role");
  const username = text(form, "username", 30);
  const reason = text(form, "decline_reason");
  if (approve && isPrivileged(role) && !can(admin.role, "admins.manage")) back(PAGE, "Only the Root user can approve an Administrator.");
  if (approve && (!Object.hasOwn(ROLES, role) || !/^[a-zA-Z0-9_.]{3,30}$/.test(username))) back(PAGE, "Choose a role and a username.");
  if (!approve && !reason) back(PAGE, "Give a reason to decline.");
  const client = await db().connect();
  let userId = "", message = "";
  try {
    await client.query("BEGIN");
    const request = (await client.query("SELECT * FROM access_request WHERE id=$1 AND status='pending' FOR UPDATE", [id])).rows[0];
    if (!request) message = "That request was already decided.";
    else {
      if (approve) userId = await insertAccount(client, { username, name: request.name, email: request.email, role, password: randomBytes(32).toString("base64url") });
      if (approve) await client.query(`UPDATE "user" SET "emailVerified"=false WHERE id=$1`, [userId]);
      await client.query(`UPDATE access_request SET status=$2, decided_by=$3, decided_at=now(), role=$4, decline_reason=$5, user_id=$6 WHERE id=$1`,
        [id, approve ? "approved" : "declined", admin.username, approve ? role : null, approve ? null : reason, userId || null]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    if ((error as { code?: string }).code !== "23505") throw error;
    message = "Username or email already has an account.";
  } finally {
    client.release();
  }
  if (message) back(PAGE, message);
  await audit(admin.username, approve ? "access.approve" : "access.decline", `request ${id}${approve ? ` as ${role}` : ""}`);
  if (!approve) back(PAGE, "Request declined.");
  back(PAGE, (await sendLink(userId, "activate")) ? "Approved. Activation link sent." : "Approved, but delivery failed. Use Resend.");
}

export async function resendActivation(form: FormData) {
  await guard("users.manage");
  const row = (await db().query(`SELECT r.user_id FROM access_request r JOIN "user" u ON u.id=r.user_id
    WHERE r.id=$1 AND NOT u."emailVerified"`, [num(form, "id")])).rows[0];
  if (!row) back(PAGE, "Nothing to resend.");
  back(PAGE, (await sendLink(row.user_id, "activate")) ? "Activation link sent." : "Delivery failed. Try again.");
}

export async function resetPassword(form: FormData) {
  const admin = await guard("users.manage");
  const password = String(form.get("password") ?? "");
  if (password.length < 12 || password.length > 128) back("/admin/users", "Temporary password: 12-128 characters.");
  const target = (await db().query(`SELECT role FROM "user" WHERE id=$1`, [text(form, "id")])).rows[0];
  if (target && isPrivileged(target.role) && !can(admin.role, "admins.manage")) back("/admin/users", "Only the Root user can reset an Administrator's password.");
  const row = (await db().query(`UPDATE "user" SET must_reset=true, "emailVerified"=true WHERE id=$1 RETURNING id, username`, [text(form, "id")])).rows[0];
  if (row) {
    await db().query(`UPDATE account SET password=$2, "updatedAt"=now() WHERE "userId"=$1 AND "providerId"='credential'`, [row.id, await hashPassword(password)]);
    await db().query(`DELETE FROM session WHERE "userId"=$1`, [row.id]);
    await db().query("UPDATE auth_link SET used_at=now() WHERE user_id=$1 AND used_at IS NULL", [row.id]);
    await db().query("DELETE FROM login_throttle WHERE key=$1", [`user:${row.username.toLowerCase()}`]);
    await audit(admin.username, "user.password_reset", row.username);
  }
  back("/admin/users", "Password reset. Give the user the temporary password; they must change it at sign-in.");
}

export async function setScope(form: FormData) {
  const admin = await guard("users.manage");
  const id = text(form, "id");
  const node = num(form, "node");
  await db().query("DELETE FROM user_scope WHERE user_id=$1", [id]);
  if (node) await db().query("INSERT INTO user_scope VALUES ($1,$2)", [id, node]);
  await audit(admin.username, "user.scope", `${id} ${node ?? "all sites"}`);
  back("/admin/users", "Site scope saved.");
}
