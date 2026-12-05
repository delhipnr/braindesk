import { capture } from "@/app/actions-work";
import UserShell from "@/components/UserShell";
import { db } from "@/lib/db";
import { guard, siteScope } from "@/lib/guard";
import { can } from "@/lib/roles";
import { overdue, TABS, visibleItems } from "@/lib/work";

export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string; msg?: string }> }) {
  const user = await guard();
  const { tab = "my", msg } = await searchParams;
  const current = TABS[tab] ?? TABS.my;
  const items = await visibleItems(user);
  const allowed = await siteScope(user);
  const sites = (await db().query("SELECT id, name FROM node WHERE type='site' ORDER BY name")).rows.filter((s) => allowed.has(s.id));
  const devices = (await db().query("SELECT id, hostname, site_id FROM device ORDER BY hostname LIMIT 1000")).rows.filter((d) => allowed.has(d.site_id));
  const rows = items.filter((i) => current.why(i, user));
  return (
    <UserShell user={user} title={tab === "unassigned" ? "Work Queue" : "My Desk"} msg={msg}>
      {can(user.role, "work.write") && (
        <form className="inline" action={capture}>
          <label className="grow">Quick Capture <input name="title" required placeholder="One line observation" /></label>
          <label>Type <select name="kind"><option value="observation">Not classified</option><option value="task">Task</option>
            <option value="process_gap">Process gap</option><option value="damage">Potential damage</option></select></label>
          <label>Site <select name="site"><option value="">None</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label>Device <select name="device"><option value="">None</option>{devices.map((d) => <option key={d.id} value={d.id}>{d.hostname}</option>)}</select></label>
          <button>Capture</button>
        </form>
      )}
      <nav className="tabs" aria-label="Work views">
        {Object.entries(TABS).map(([key, t]) => (
          <a key={key} href={`/work?tab=${key}`} aria-current={t === current ? "page" : undefined}>{t.label} ({items.filter((i) => t.why(i, user)).length})</a>
        ))}
      </nav>
      {rows.length === 0 ? <p>Nothing here.</p> : (
        <table>
          <thead><tr><th>Item</th><th>Type</th><th>Site</th><th>Owner</th><th>Next action</th><th>Due</th><th>Why here</th></tr></thead>
          <tbody>{rows.map((i) => (
            <tr key={i.id} className={overdue(i) ? "late" : undefined}>
              <td><a href={`/work/${i.id}`}>#{i.id} {i.title}</a></td><td>{i.kind.replace("_", " ")}</td><td>{i.site}</td>
              <td>{i.owner ?? "Unassigned"}</td><td>{i.next_action}</td><td>{i.due_at?.toLocaleString()}</td><td>{current.why(i, user)}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </UserShell>
  );
}
