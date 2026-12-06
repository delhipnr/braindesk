import UserShell from "@/components/UserShell";
import UsersAdmin from "@/components/UsersAdmin";
import { db } from "@/lib/db";
import { guard } from "@/lib/guard";
import { can } from "@/lib/roles";

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const user = await guard("users.manage");
  const users = await db().query(`SELECT id, username, name, email, role,
    (SELECT node_id FROM user_scope s WHERE s.user_id = u.id LIMIT 1) AS scope FROM "user" u ORDER BY username`);
  const nodes = await db().query("SELECT id, name, type FROM node ORDER BY type, name");
  return <UserShell user={user} title="Users" msg={(await searchParams).msg}><UsersAdmin users={users.rows} nodes={nodes.rows} isRoot={can(user.role, "admins.manage")} /></UserShell>;
}
