import { db } from "@/lib/db";
import { audit, fail, requireApi } from "@/lib/access";
import { checkAccount, insertAccount } from "@/lib/accounts.mjs";
import { can, ROLES, isPrivileged } from "@/lib/roles";

export async function GET(request: Request) {
  const admin = await requireApi(request, "users.manage");
  if (admin instanceof Response) return admin;
  const users = await db().query(`SELECT id, username, name, email, role FROM "user" ORDER BY username`);
  return Response.json({ users: users.rows });
}

export async function POST(request: Request) {
  const admin = await requireApi(request, "users.manage");
  if (admin instanceof Response) return admin;
  const body = (await request.json().catch(() => null)) ?? {};
  const problem = checkAccount(body) ?? (Object.hasOwn(ROLES, body.role) ? null : "Choose a role");
  if (problem) return fail(400, problem);
  if (isPrivileged(body.role) && !can(admin.role, "admins.manage")) return fail(403, "Only the Root user can add Administrators");
  const client = await db().connect();
  try {
    await client.query("BEGIN");
    await insertAccount(client, body);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    if ((error as { code?: string }).code === "23505") return fail(409, "Username or email already exists");
    throw error;
  } finally {
    client.release();
  }
  await audit(admin.username, "user.create", `${body.username} as ${body.role}`);
  return Response.json({ ok: true }, { status: 201 });
}

export async function PATCH(request: Request) {
  const admin = await requireApi(request, "users.manage");
  if (admin instanceof Response) return admin;
  const { id, role } = (await request.json().catch(() => null)) ?? {};
  if (typeof id !== "string" || !Object.hasOwn(ROLES, role)) return fail(400, "Choose a role");
  const client = await db().connect();
  try {
    await client.query("BEGIN");
    const before = (await client.query(`SELECT role FROM "user" WHERE id = $1`, [id])).rows[0]?.role;
    if ((isPrivileged(role) || isPrivileged(before ?? "")) && !can(admin.role, "admins.manage")) {
      await client.query("ROLLBACK");
      return fail(403, "Only the Root user can change Administrators");
    }
    // Lock the administrators so two changes cannot remove the last one.
    const admins = await client.query(`SELECT id FROM "user" WHERE role = 'administrator' FOR UPDATE`);
    if (role !== "administrator" && admins.rows.length === 1 && admins.rows[0].id === id) {
      await client.query("ROLLBACK");
      return fail(409, "At least one Administrator is required");
    }
    const changed = await client.query(
      `UPDATE "user" SET role = $2, "updatedAt" = now() WHERE id = $1 RETURNING username`, [id, role]);
    await client.query("COMMIT");
    if (!changed.rowCount) return fail(404, "User not found");
    await audit(admin.username, "user.role", `${changed.rows[0].username} to ${role}`);
    return Response.json({ ok: true });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
