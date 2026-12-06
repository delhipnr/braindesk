import { fetchNow, saveProfile, toggleProfile } from "@/app/actions-orch";
import LiveRefresh from "@/components/LiveRefresh";
import UserShell from "@/components/UserShell";
import { db } from "@/lib/db";
import { guard } from "@/lib/guard";

const when = (d: Date | null) => (d ? new Date(d).toLocaleString() : "never");

export default async function Page({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const user = await guard("integrations.manage");
  const profiles = (await db().query(`SELECT id, name, url, username, kind, settings, telemetry_sec, telemetry_limit, watch, telemetry_status, interval_min, enabled, next_run, last_run, running, last_status, last_message, edge_count
    FROM fetch_profile ORDER BY name`)).rows;
  const fields = (p?: (typeof profiles)[number]) => (<>
    {p && <input type="hidden" name="id" value={p.id} />}
    <label>Product <select name="kind" defaultValue={p?.kind ?? "velocloud"}><option value="velocloud">VeloCloud Orchestrator (SD-WAN)</option><option value="mist">Juniper Mist (APs, switches)</option></select></label>
    <label>Profile name <input name="name" required defaultValue={p?.name} placeholder="Production orchestrator" /></label>
    <label>Orchestrator address <input name="url" required defaultValue={p?.url} placeholder="https://vco.example.net" size={28} /></label>
    <label>Username / Mist organization id <input name="username" required defaultValue={p?.username} autoComplete="off" /></label>
    <label>Password / Mist API token <input name="password" type="password" required={!p} autoComplete="new-password" placeholder={p ? "leave blank to keep" : ""} /></label>
    <label>Fetch every (minutes) <input name="interval" type="number" min={5} max={1440} defaultValue={p?.interval_min ?? 30} style={{ width: 80 }} /></label>
    <label>Live telemetry every (seconds, 0 = off, minimum 5) <input name="telemetry_sec" type="number" min={0} max={3600} defaultValue={p?.telemetry_sec ?? 0} style={{ width: 80 }} /></label>
    <label>Max edges polled <input name="telemetry_limit" type="number" min={1} max={100} defaultValue={p?.telemetry_limit ?? 10} style={{ width: 70 }} /></label>
    <label>Watch (edge names or ids, comma separated; empty = first connected) <input name="watch" defaultValue={p?.watch ?? ""} size={30} /></label>
    <label><input type="checkbox" name="verify_tls" value="1" defaultChecked={p?.settings?.verify_tls !== false} /> Check TLS certificate (Mist)</label>
    <label>CA bundle path (Mist, optional) <input name="ca_cert" defaultValue={p?.settings?.ca_cert ?? ""} size={30} placeholder="path to a .crt file" /></label>
  </>);
  return (
    <UserShell user={user} title="Orchestrators" msg={(await searchParams).msg}>
      <LiveRefresh />
      <p>Each profile is one read-only login to a VeloCloud Orchestrator or a Juniper Mist organization. BrainDesk fetches its devices on the schedule and lists them in
        Inventory under <b>Discovered profile</b>. With live telemetry on, a collector also saves CPU, memory, links, top talkers and port counters every few seconds (see <a href="/telemetry">Telemetry</a>). The password is stored encrypted and is never shown or exported.</p>
      {profiles.length === 0 ? <p>No profiles yet.</p> : (
        <table>
          <thead><tr><th>Profile</th><th>Status</th><th>Edges</th><th>Last fetch</th><th>Next fetch</th><th>Actions</th></tr></thead>
          <tbody>{profiles.map((p) => (
            <tr key={p.id}>
              <td><b>{p.name}</b><br />{p.url}<br />{p.username}<br /><span className="badge">{p.kind === "mist" ? "Juniper Mist" : "VeloCloud"}</span></td>
              <td>{p.running ? "Fetching now…" : !p.enabled ? "Paused" : p.last_status === "error" ? "Problem" : p.last_status === "ok" ? "Working" : "Waiting for first fetch"}
                <br /><small>{p.last_message}</small>
                <br /><small>Telemetry: {p.telemetry_sec ? `every ${p.telemetry_sec}s — ${p.telemetry_status ?? "starting"}` : "off"}</small></td>
              <td>{p.edge_count}</td><td>{when(p.last_run)}</td><td>{p.enabled ? when(p.next_run) : "paused"}</td>
              <td>
                <form action={fetchNow}><input type="hidden" name="id" value={p.id} /><button disabled={p.running}>Fetch now</button></form>
                <form action={toggleProfile}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="enabled" value={p.enabled ? "0" : "1"} />
                  <button>{p.enabled ? "Pause" : "Resume"}</button></form>
                <details><summary>Edit</summary><form className="inline" action={saveProfile}>{fields(p)}<button>Save</button></form></details>
              </td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <h2>Add profile</h2>
      <form className="inline" action={saveProfile} aria-label="Add orchestrator profile">{fields()}<button>Add profile</button></form>
    </UserShell>
  );
}
