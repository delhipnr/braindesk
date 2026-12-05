import { addPilot, addPolicy, addRelease } from "@/app/actions-sites";
import UserShell from "@/components/UserShell";
import { db } from "@/lib/db";
import { guard } from "@/lib/guard";
import { loadCatalog, scopeKey, standardFor, STATUS, statusOf, today } from "@/lib/rules.mjs";

export default async function Page({ searchParams }: { searchParams: Promise<{ msg?: string; on?: string }> }) {
  const user = await guard("lifecycle.manage");
  const { msg, on } = await searchParams;
  const date = on && /^\d{4}-\d{2}-\d{2}$/.test(on) ? on : today();
  const catalog = await loadCatalog(db());
  const sites = (await db().query("SELECT id, name FROM node WHERE type='site' ORDER BY name")).rows;
  const devices = (await db().query("SELECT d.id, d.hostname, n.name AS site FROM device d JOIN node n ON n.id=d.site_id ORDER BY d.hostname")).rows;
  const pick = <label>Release <select name="release" required>{catalog.releases.map((r) => <option key={r.id} value={r.id}>{r.vendor} {r.family} {r.os} {r.version}</option>)}</select></label>;
  return (
    <UserShell user={user} title="Lifecycle Versions" msg={msg}>
      <form className="inline" action="/admin/lifecycle"><label>Policy as of <input type="date" name="on" defaultValue={date} /></label><button>Show</button></form>
      <table>
        <thead><tr><th>Vendor</th><th>Family</th><th>OS/train</th><th>Version</th><th>Status</th><th>Scope standard</th><th>End of engineering</th><th>End of support</th><th>End of life</th><th>Source</th><th>Verified</th><th>History</th></tr></thead>
        <tbody>{catalog.releases.map((r) => (
          <tr key={r.id}>
            <td>{r.vendor}</td><td>{r.family}</td><td>{r.os}</td><td>{r.version}</td><td>{STATUS[statusOf(catalog, r, date) as keyof typeof STATUS]}</td>
            <td>{standardFor(catalog, scopeKey(r), date)?.version ?? "None"}</td>
            {[r.end_engineering, r.end_support, r.end_life, r.source, r.verified].map((v, i) => <td key={i} className={v ? undefined : "unknown"}>{v ?? "Unknown: follow up"}</td>)}
            <td>{catalog.policies.filter((p) => p.release_id === r.id).map((p) => <div key={p.id}>{p.effective}: {STATUS[p.status as keyof typeof STATUS]} ({p.actor})</div>)}</td>
          </tr>
        ))}</tbody>
      </table>
      <h2>Add or update release</h2>
      <form className="inline" action={addRelease}>
        {["vendor", "family", "os", "version"].map((k) => <label key={k}>{k === "os" ? "OS/train" : k[0].toUpperCase() + k.slice(1)} <input name={k} required /></label>)}
        <label>End of engineering <input type="date" name="end_engineering" /></label>
        <label>End of support <input type="date" name="end_support" /></label>
        <label>End of life <input type="date" name="end_life" /></label>
        <label>Source <input name="source" /></label>
        <label>Last verified <input type="date" name="verified" /></label>
        <button>Save release</button>
      </form>
      <p className="note">Blank dates are stored as unknown. Saving an existing version replaces its dates and source.</p>
      <h2>Policy decision (promote on a date)</h2>
      <form className="inline" action={addPolicy}>{pick}
        <label>Status <select name="status">{Object.entries(STATUS).filter(([v]) => v !== "unreviewed").map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label>Effective <input type="date" name="effective" required defaultValue={today()} /></label>
        <button>Record decision</button>
      </form>
      <h2>Pilot assignment</h2>
      <form className="inline" action={addPilot}>{pick}
        <label>Pilot site <select name="site"><option value="">None</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label>Pilot device <select name="device"><option value="">None</option>{devices.map((d) => <option key={d.id} value={d.id}>{d.site} / {d.hostname}</option>)}</select></label>
        <button>Assign pilot</button>
      </form>
      <ul>{catalog.pilots.map((p, i) => <li key={i}>{catalog.releases.find((r) => r.id === p.release_id)?.version} pilot: {sites.find((s) => s.id === p.site_id)?.name ?? devices.find((d) => d.id === p.device_id)?.hostname}</li>)}</ul>
    </UserShell>
  );
}
