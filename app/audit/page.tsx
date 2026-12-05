import { redirect } from "next/navigation";
import UserShell from "@/components/UserShell";
import { currentUser } from "@/lib/access";
import { db } from "@/lib/db";
import { can } from "@/lib/roles";

export default async function AuditPage() {
  const user = await currentUser();
  if (!user) redirect("/");
  if (!can(user.role, "audit.read")) {
    return <UserShell user={user} title="Audit history"><p className="panel">Your role does not allow this page.</p></UserShell>;
  }
  const log = await db().query("SELECT id, at, actor, action, detail FROM audit_log ORDER BY id DESC LIMIT 200");
  return (
    <UserShell user={user} title="Audit history">
      <section className="panel">
        <table>
          <thead><tr><th>Time</th><th>Who</th><th>Action</th><th>Detail</th></tr></thead>
          <tbody>
            {log.rows.map((r) => (
              <tr key={r.id}><td>{r.at.toLocaleString()}</td><td>{r.actor}</td><td>{r.action}</td><td>{r.detail}</td></tr>
            ))}
          </tbody>
        </table>
      </section>
    </UserShell>
  );
}
