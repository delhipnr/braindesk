import LiveRefresh from "./LiveRefresh";
import type { User } from "@/lib/access";
import { db } from "@/lib/db";
import { siteScope } from "@/lib/guard";
import { can } from "@/lib/roles";
import { overdue, visibleItems } from "@/lib/work";

// Live launchpad: counts come from the database each time, limited to the user's sites.
export default async function Overview({ user }: { user: User }) {
  const allowed = [...(await siteScope(user))];
  const one = async (sql: string) => (await db().query(sql, [allowed])).rows[0].n as number;
  const devices = await one("SELECT count(*)::int AS n FROM device WHERE site_id = ANY($1)");
  const unplaced = await one("SELECT count(*)::int AS n FROM device WHERE site_id IS NULL AND $1::int[] IS NOT NULL");
  const drawn = await one("SELECT count(*)::int AS n FROM site_diagram WHERE site_id = ANY($1)");
  const items = await visibleItems(user);
  const open = items.filter((i) => i.status === "open");
  const late = open.filter(overdue).length;
  const tiles: [string, number, string, string, boolean?][] = [
    ["Sites", allowed.length, `${drawn} with a diagram`, "/sites"],
    ["Devices", devices, "placed at sites", "/inventory"],
    ["Discovered", unplaced, "waiting for a site", "/inventory?site=none", unplaced > 0],
    ["Open work", open.length, "items", "/work?tab=all"],
    ["Overdue", late, late ? "need attention" : "all on time", "/work?tab=overdue", late > 0],
    ["My work", open.filter((i) => i.owner_id === user.id).length, "owned by you", "/work"],
  ];
  const feed = can(user.role, "audit.read")
    ? (await db().query("SELECT at, actor, action, detail FROM audit_log ORDER BY at DESC LIMIT 8")).rows : [];
  return (
    <>
      <LiveRefresh />
      <p className="note"><span className="beat" />Live · updated {new Date().toLocaleTimeString()}</p>
      <ul className="tiles">{tiles.map(([name, count, hint, href, alert]) => (
        <li key={name}><a href={href} className={alert ? "card alert" : "card"}><span>{name}</span><b>{count}</b><span className="note">{hint}</span></a></li>
      ))}</ul>
      {feed.length > 0 && <>
        <h2>Recent activity</h2>
        <ul className="feed">{feed.map((f, i) => <li key={i}><b>{f.actor}</b> {f.action} {f.detail} <span className="note">{f.at.toLocaleString()}</span></li>)}</ul>
      </>}
    </>
  );
}
