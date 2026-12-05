import { parse } from "@/lib/devstats";
import type { Item } from "./Diagram";

type Stats = Record<string, { output: string; at: string }>;
const tone = (ok: boolean) => (ok ? "#16a34a" : "#dc2626");

export default function StatsCard({ label, kind, stats, item }: { label: string; kind: string; stats?: Stats; item?: Item }) {
  const facts = item ? ([["Vendor / model", `${item.vendor} ${item.model}`], ["IP", item.ip], ["Serial", item.serial], ["OS", `${item.os} ${item.version}`]] as const)
    .filter(([, v]) => v.trim()) : [];
  return (
    <>
      <strong>{label}</strong> <span className="note">{kind}</span>
      {facts.map(([k, v]) => <div key={k}>{k}: {v}</div>)}
      {!stats && <p className="note">No command output attached yet.</p>}
      {Object.entries(stats ?? {}).map(([command, { output, at }]) => {
        const p = parse(command, output);
        return (
          <section key={command}>
            <h3>{command}</h3>
            {p.units.map((u) => (
              <div key={u.id} className="unit" style={{ borderLeftColor: tone(u.ok) }}>
                <b>Member {u.id} · {u.role}</b> <span style={{ color: tone(u.ok) }}>{u.state}</span><br /><span className="note">{u.detail}</span>
              </div>
            ))}
            {p.ports.length > 0 && <>
              <div>{p.ports.filter((x) => x.ok).length} up, {p.ports.filter((x) => !x.ok).length} not up</div>
              <div className="ports">{[...p.ports].sort((a, b) => Number(a.ok) - Number(b.ok)).slice(0, 48).map((x, i) => (
                <span key={i} style={{ background: tone(x.ok) }}>{x.member && `m${x.member} `}{x.name} {x.state}{x.speed && ` ${Number(x.speed) / 1000}G`}</span>
              ))}</div>
            </>}
            {p.facts.slice(0, 10).map(([k, v], i) => <div key={i}>{k}: {v}</div>)}
            {p.lines.length > 0 && <pre>{p.lines.join("\n")}</pre>}
            <p className="note">Pasted {at}. Not live.</p>
          </section>
        );
      })}
    </>
  );
}
