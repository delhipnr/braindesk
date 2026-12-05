import { readFile } from "node:fs/promises";
import { addNode, saveAddress } from "@/app/actions-sites";
import Diagram, { type Item } from "@/components/Diagram";
import UserShell from "@/components/UserShell";
import { db } from "@/lib/db";
import { guard, siteScope } from "@/lib/guard";
import { can } from "@/lib/roles";
import { assess, loadCatalog } from "@/lib/rules.mjs";
import { path, sitesUnder, type Node } from "@/lib/sites";

type Device = { id: number; site_id: number; hostname: string; vendor: string; family: string; os: string; version: string; observed_at: Date | null };
type Query = { node?: string; city?: string; state?: string; tab?: string; metric?: string; msg?: string };

const METRICS = { outdated: "Outdated", mismatch: "Policy Mismatch", pilot: "Test/Pilot", unknown: "Unknown/Unassessed", compliant: "Fully compliant", coverage: "Inventory coverage" } as const;

export default async function Page({ searchParams }: { searchParams: Promise<Query> }) {
  const user = await guard();
  const q = await searchParams;
  const allowed = await siteScope(user);
  const all = (await db().query("SELECT * FROM node ORDER BY name")).rows as Node[];
  const nodeId = Number(q.node) || null;
  const inScope = sitesUnder(all, nodeId).filter((s) => allowed.has(s.id));
  const crumbs = nodeId && inScope.length >= 0 ? path(all, nodeId) : [];
  const sites = inScope.filter((s) => (!q.city || s.city === q.city) && (!q.state || s.state === q.state));
  const node = all.find((n) => n.id === nodeId);
  const devices = ((await db().query("SELECT * FROM device ORDER BY hostname")).rows as Device[]).filter((d) => sites.some((s) => s.id === d.site_id));
  const catalog = await loadCatalog(db());
  const assessed = devices.map((d) => ({ ...d, a: assess(catalog, d) }));
  const lifecycle = q.tab === "lifecycle";
  const link = (extra: Record<string, string>) => "/sites?" + new URLSearchParams(
    Object.entries({ node: q.node, city: q.city, state: q.state, tab: q.tab, ...extra }).filter(([, v]) => v) as [string, string][]);

  const matches = (siteId: number, metric: string) => {
    const mine = assessed.filter((d) => d.site_id === siteId);
    if (metric === "coverage") return mine.length > 0;
    if (metric === "unknown") return mine.length === 0 || mine.some((d) => d.a.unknown);
    if (metric === "compliant") return mine.length > 0 && mine.every((d) => !d.a.unknown && !d.a.outdated && !d.a.mismatch);
    return mine.some((d) => d.a[metric as "outdated" | "mismatch" | "pilot"]);
  };
  const metric = q.metric && q.metric in METRICS ? q.metric : null;
  const drill = metric ? sites.filter((s) => matches(s.id, metric)) : [];

  const site = node?.type === "site" && allowed.has(node.id) ? (node as Node & { address: string | null }) : null;
  const drawing = site ? (await db().query("SELECT data, updated_on::text AS date FROM site_diagram WHERE site_id=$1", [site.id])).rows[0] : null;
  const logo = site ? `data:image/png;base64,${(await readFile("assets/logo.png").catch(() => Buffer.alloc(0))).toString("base64")}` : "";
  const editable = can(user.role, "work.write");
  const models = site ? (await db().query("SELECT id, vendor, model, photo FROM device_model ORDER BY vendor, model")).rows : [];

  return (
    <UserShell user={user} title={node?.name ?? "Sites"} msg={q.msg}>
      <p aria-label="Breadcrumbs"><a href="/sites">All sites</a>{crumbs.map((c) => <span key={c.id}> / <a href={`/sites?node=${c.id}`}>{c.name}</a></span>)}</p>
      <nav className="tabs">
        <a href={link({ tab: "", metric: "" })} aria-current={lifecycle ? undefined : "page"}>Sites</a>
        <a href={link({ tab: "lifecycle" })} aria-current={lifecycle ? "page" : undefined}>Lifecycle</a>
      </nav>
      <form className="inline" action="/sites">
        {q.node && <input type="hidden" name="node" value={q.node} />}
        {q.tab && <input type="hidden" name="tab" value={q.tab} />}
        {(["state", "city"] as const).map((k) => (
          <label key={k}>{k === "city" ? "City" : "State"} <select name={k} defaultValue={q[k] ?? ""}><option value="">All</option>
            {[...new Set(inScope.map((s) => s[k]).filter(Boolean))].map((v) => <option key={v}>{v}</option>)}</select></label>
        ))}
        <button>Filter</button>
      </form>

      {lifecycle ? (
        sites.length === 0 ? <p>No sites in this scope.</p> : <>
          <ul className="metrics">{Object.entries(METRICS).map(([key, name]) => {
            const count = sites.filter((s) => matches(s.id, key)).length;
            return <li key={key} className="card"><a href={link({ metric: key })} data-testid={key}>{name}: {count} of {sites.length} sites · {Math.round((count / sites.length) * 100)}%</a></li>;
          })}</ul>
          {metric && (drill.length === 0 ? <p>No sites match {METRICS[metric as keyof typeof METRICS]}.</p> : (
            <table>
              <thead><tr><th>Site</th><th>Device</th><th>Version</th><th>Expected standard</th><th>Reason</th></tr></thead>
              <tbody>{drill.flatMap((s) => {
                const mine = assessed.filter((d) => d.site_id === s.id && (metric === "coverage" || metric === "compliant" || d.a[metric as "outdated"]));
                const name = <a href={`/sites?node=${s.id}`}>{s.name}</a>;
                return mine.length ? mine.map((d) => (
                  <tr key={d.id}><td>{name}</td><td>{d.hostname}</td><td>{d.family} {d.os} {d.version}</td><td>{d.a.expected}</td><td>{d.a.reasons.join("; ") || "Meets rules"}</td></tr>
                )) : [<tr key={`s${s.id}`}><td>{name}</td><td colSpan={4}>No inventory</td></tr>];
              })}</tbody>
            </table>
          ))}
        </>
      ) : (
        <>
          {sites.length === 0 ? <p>No sites in this scope.</p> : (
            <table>
              <thead><tr><th>ID</th><th>Site</th><th>Code</th><th>City</th><th>State</th><th>Devices</th></tr></thead>
              <tbody>{sites.map((s) => (
                <tr key={s.id}><td>{s.id}</td><td><a href={`/sites?node=${s.id}`}>{s.name}</a></td><td>{s.code}</td><td>{s.city}</td><td>{s.state}</td>
                  <td>{devices.filter((d) => d.site_id === s.id).length}</td></tr>
              ))}</tbody>
            </table>
          )}
          {editable && allowed.size > 0 && (
            <details open={!!site && !site.address}>
              <summary>Site address</summary>
              <form className="inline" action="/sites">
                <label>Site <select name="node" key={site?.id} defaultValue={site?.id ?? ""} required><option value="">Choose a site</option>
                  {all.filter((n) => allowed.has(n.id)).map((n) => <option key={n.id} value={n.id}>{path(all, n.id).map((p) => p.name).join(" / ")}</option>)}</select></label>
                <button>Open</button>
              </form>
              {site && (
                <form className="inline" action={saveAddress} key={site.id}>
                  <input type="hidden" name="site" value={site.id} />
                  <label>Address <input name="address" size={50} defaultValue={site.address ?? ""} /></label>
                  <label>City <input name="city" defaultValue={site.city ?? ""} /></label>
                  <label>State <input name="state" defaultValue={site.state ?? ""} /></label>
                  <label>Site code <input name="code" defaultValue={site.code ?? ""} /></label>
                  <button>Save address</button>
                </form>
              )}
            </details>
          )}
          {site && <>
            {site.address && <p>{[site.address, site.city, site.state].filter(Boolean).join(", ")}</p>}
            <h2>Network diagram</h2>
            <Diagram key={site.id} siteId={site.id} title={path(all, site.id).map((p) => p.name).join(" / ")} logo={logo} editable={editable}
              devices={devices as unknown as Item[]} models={models} saved={drawing?.data} savedDate={drawing?.date ?? ""} />
          </>}
          {node?.type === "site" && sites.length === 1 && <>
            <h2>Manifest and device inventory</h2>
            {devices.length === 0 ? <p>No devices recorded.</p> : (
              <table>
                <thead><tr><th>ID</th><th>Hostname</th><th>Vendor</th><th>Family</th><th>OS</th><th>Version</th><th>Last observed</th></tr></thead>
                <tbody>{devices.map((d) => (
                  <tr key={d.id}><td>{d.id}</td><td>{d.hostname}</td><td>{d.vendor}</td><td>{d.family}</td><td>{d.os}</td><td>{d.version}</td><td>{d.observed_at?.toLocaleString() ?? "Unknown"}</td></tr>
                ))}</tbody>
              </table>
            )}
          </>}
          {can(user.role, "sites.manage") && (
            <form className="inline" action={addNode}>
              <label>Add <select name="type" defaultValue={node ? { organization: "region", region: "country", country: "site", site: "site" }[node.type] : "organization"}>
                <option value="organization">Organization</option><option value="region">Region</option><option value="country">Country</option><option value="site">Site</option></select></label>
              <label>Under <select name="parent" defaultValue={node && node.type !== "site" ? node.id : ""}><option value="">(none)</option>
                {all.filter((n) => n.type !== "site").map((n) => <option key={n.id} value={n.id}>{path(all, n.id).map((p) => p.name).join(" / ")}</option>)}</select></label>
              <label>Name <input name="name" required /></label>
              <label>Code <input name="code" /></label>
              <label>City <input name="city" /></label>
              <label>State <input name="state" /></label>
              <button>Add</button>
            </form>
          )}
        </>
      )}
    </UserShell>
  );
}
