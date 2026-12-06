import { fetchNow, saveProfile, toggleProfile } from "@/app/actions-orch";
import LiveRefresh from "@/components/LiveRefresh";
import UserShell from "@/components/UserShell";
import { db } from "@/lib/db";
import { guard } from "@/lib/guard";

const when = (d: Date | null) => (d ? new Date(d).toLocaleString() : "never");

export default async function Page({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const user = await guard("integrations.manage");
  const profiles = (await db().query(`SELECT id, name, url, username, interval_min, enabled, next_run, last_run, running, last_status, last_message, edge_count
    FROM fetch_profile ORDER BY name`)).rows;
  const fields = (p?: (typeof profiles)[number]) => (<>
    {p && <input type="hidden" name="id" value={p.id} />}
    <label>Profile name <input name="name" required defaultValue={p?.name} placeholder="Production orchestrator" /></label>
    <label>Orchestrator address <input name="url" required defaultValue={p?.url} placeholder="https://vco.example.net" size={28} /></label>
    <label>Username <input name="username" required defaultValue={p?.username} autoComplete="off" /></label>
    <label>Password <input name="password" type="password" required={!p} autoComplete="new-password" placeholder={p ? "leave blank to keep" : ""} /></label>
    <label>Fetch every (minutes) <input name="interval" type="number" min={5} max={1440} defaultValue={p?.interval_min ?? 30} style={{ width: 80 }} /></label>
  </>);
  return (
    <UserShell user={user} title="Orchestrators" msg={(await searchParams).msg}>
      <LiveRefresh />
      <p>Each profile is one VeloCloud Orchestrator login (read-only). BrainDesk fetches its edges again and again on the schedule and lists them in
        Inventory under <b>Discovered profile</b>. The password is stored encrypted and is never shown or exported.</p>
      {profiles.length === 0 ? <p>No profiles yet.</p> : (
        <table>
          <thead><tr><th>Profile</th><th>Status</th><th>Edges</th><th>Last fetch</th><th>Next fetch</th><th>Actions</th></tr></thead>
          <tbody>{profiles.map((p) => (
            <tr key={p.id}>
              <td><b>{p.name}</b><br />{p.url}<br />{p.username}</td>
              <td>{p.running ? "Fetching now…" : !p.enabled ? "Paused" : p.last_status === "error" ? "Problem" : p.last_status === "ok" ? "Working" : "Waiting for first fetch"}
                <br /><small>{p.last_message}</small></td>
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
