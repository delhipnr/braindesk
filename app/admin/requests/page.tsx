import { decideRequest, resendActivation } from "@/app/actions-admin";
import UserShell from "@/components/UserShell";
import { db } from "@/lib/db";
import { guard } from "@/lib/guard";
import { ROLES } from "@/lib/roles";

export default async function Page({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const user = await guard("users.manage");
  const rows = (await db().query(`SELECT r.*, u."emailVerified" AS active,
    (SELECT status FROM mail_log m WHERE m.user_id=r.user_id ORDER BY m.id DESC LIMIT 1) AS delivery
    FROM access_request r LEFT JOIN "user" u ON u.id=r.user_id ORDER BY r.status <> 'pending', r.id DESC`)).rows;
  return (
    <UserShell user={user} title="Access requests" msg={(await searchParams).msg}>
      {rows.length === 0 && <p>No requests.</p>}
      {rows.map((r) => (
        <article className="card" id={`request-${r.id}`} key={r.id}>
          <h2>#{r.id} {r.name} · {r.team}</h2>
          <p>{r.email} · asks for {ROLES[r.requested_level as keyof typeof ROLES]} · {r.reason}</p>
          {r.status === "pending" ? (
            <form className="inline" action={decideRequest}>
              <input type="hidden" name="id" value={r.id} />
              <label>Username <input name="username" defaultValue={r.email.split("@")[0].replace(/[^a-zA-Z0-9_.]/g, "_").slice(0, 30)} /></label>
              <label>Role <select name="role" defaultValue="">
                <option value="" disabled>Select a role</option>
                {Object.entries(ROLES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select></label>
              <button name="decision" value="approve">Approve</button>
              <label>Decline reason <input name="decline_reason" /></label>
              <button name="decision" value="decline">Decline</button>
            </form>
          ) : (
            <p>{r.status} by {r.decided_by} on {r.decided_at.toLocaleString()}
              {r.role && ` as ${ROLES[r.role as keyof typeof ROLES]}`}{r.decline_reason && `: ${r.decline_reason}`}
              {r.status === "approved" && ` · ${r.active ? "activated" : `delivery ${r.delivery}`}`}</p>
          )}
          {r.status === "approved" && !r.active && (
            <form action={resendActivation}><input type="hidden" name="id" value={r.id} /><button className="link">Resend activation</button></form>
          )}
        </article>
      ))}
    </UserShell>
  );
}
