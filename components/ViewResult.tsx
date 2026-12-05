import { run, show, type Definition, type Field } from "@/lib/views";
import type { Item } from "@/lib/work";

export default function ViewResult({ items, definition: d, fields }: { items: Item[]; definition: Definition; fields: Field[] }) {
  const result = run(items, d);
  const hidden = new Set(fields.filter((f) => f.hidden).map((f) => `custom.${f.key}`));
  const columns = d.columns.filter((c) => !hidden.has(c));
  const heading = (c: string) => fields.find((f) => `custom.${f.key}` === c)?.label ?? c.replace("_", " ");
  const cell = (i: Item, c: string) => (c === "title" ? <a href={`/work/${i.id}`}>#{i.id} {i.title}</a> : show(i, c));
  if (!result.count) return <p>No matching items.</p>;
  return (
    <div className={d.layout === "board" ? "board" : "stack"} data-testid="result">
      {result.groups.map(([group, rows]) => (
        <section key={group}>
          {d.groupBy && <h2>{heading(d.groupBy)}: {group} ({rows.length})</h2>}
          {d.layout === "board" ? rows.map((i) => (
            <article key={i.id} className={result.marked(i) ? "card late" : "card"}>
              {columns.map((c) => <div key={c}>{c !== "title" && <span className="note">{heading(c)}: </span>}{cell(i, c)}</div>)}
            </article>
          )) : (
            <table>
              <thead><tr>{columns.map((c) => <th key={c}>{heading(c)}</th>)}</tr></thead>
              <tbody>{rows.map((i) => <tr key={i.id} className={result.marked(i) ? "late" : undefined}>{columns.map((c) => <td key={c}>{cell(i, c)}</td>)}</tr>)}</tbody>
            </table>
          )}
        </section>
      ))}
    </div>
  );
}
