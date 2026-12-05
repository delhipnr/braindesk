import { applyChange, restore, saveField } from "@/app/actions-views";
import UserShell from "@/components/UserShell";
import ViewResult from "@/components/ViewResult";
import { db } from "@/lib/db";
import { guard } from "@/lib/guard";
import { can } from "@/lib/roles";
import { claudePrompt, DEFAULT, parseChange, type Change, type Field } from "@/lib/views";
import { visibleItems } from "@/lib/work";

export default async function Page({ searchParams }: { searchParams: Promise<{ view?: string; change?: string; layout?: string; msg?: string }> }) {
  const user = await guard();
  const q = await searchParams;
  const fields = (await db().query("SELECT * FROM custom_field ORDER BY label")).rows as Field[];
  const views = (await db().query(`SELECT s.id, s.name, v.version, v.definition FROM saved_view s
    JOIN LATERAL (SELECT * FROM view_version WHERE view_id=s.id ORDER BY version DESC LIMIT 1) v ON true
    WHERE s.owner_id=$1 ORDER BY s.name`, [user.id])).rows;
  const view = views.find((v) => v.id === Number(q.view));
  const items = await visibleItems(user);
  let preview: Change | null = null, error = "";
  if (q.change) {
    try { preview = parseChange(q.change, fields); } catch (e) { error = (e as Error).message; }
  }
  const saved = view?.definition ?? DEFAULT;
  const shown = preview?.definition ?? { ...saved, layout: q.layout === "board" || q.layout === "table" ? q.layout : saved.layout };
  const previewFields = [...fields, ...(preview?.addFields ?? []).map((f) => ({ ...f, hidden: false }))];
  return (
    <UserShell user={user} title="Views" msg={error || q.msg}>
      <nav className="tabs">
        <a href="/views" aria-current={view ? undefined : "page"}>Open work</a>
        {views.map((v) => <a key={v.id} href={`/views?view=${v.id}`} aria-current={v === view ? "page" : undefined}>{v.name} (v{v.version})</a>)}
      </nav>
      <p>Layout: <a href={`/views?${view ? `view=${view.id}&` : ""}layout=table`}>Table</a> · <a href={`/views?${view ? `view=${view.id}&` : ""}layout=board`}>Board</a></p>
      {view && <form action={restore}><input type="hidden" name="view" value={view.id} /><button className="link">Restore previous definition</button></form>}
      {preview && <section className="card">
        <h2>Preview: {preview.name} (not saved)</h2>
        {preview.addFields.length > 0 && <p>New fields: {preview.addFields.map((f) => f.label).join(", ")}</p>}
        <form action={applyChange}><input type="hidden" name="change" value={q.change} /><button>Apply and save</button></form>
      </section>}
      <ViewResult items={items} definition={shown} fields={previewFields} />

      <h2>Change with Claude</h2>
      <p className="note">1. Copy this prompt into Claude and add your request. It contains the view definition and field names, no work data. 2. Paste Claude&apos;s JSON below and preview.</p>
      <textarea readOnly rows={8} aria-label="Prompt for Claude" value={claudePrompt(view?.name ?? "New view", saved, fields)} />
      <form className="stack" action="/views">
        {view && <input type="hidden" name="view" value={view.id} />}
        <textarea name="change" rows={8} aria-label="Claude's change" required defaultValue={q.change} />
        <button>Preview</button>
      </form>

      <h2>Custom fields</h2>
      {fields.map((f) => (
        <form key={f.key} action={saveField}><input type="hidden" name="key" value={f.key} />
          {f.label} (custom.{f.key}, {f.type}){f.hidden && " · hidden"}{" "}
          {can(user.role, "work.write") && <button className="link" name="toggle" value="1">{f.hidden ? "Show" : "Hide"}</button>}
        </form>
      ))}
      {can(user.role, "work.write") && (
        <form className="inline" action={saveField}>
          <label>Key <input name="key" required /></label><label>Label <input name="label" required /></label>
          <label>Type <select name="type"><option>text</option><option>number</option><option>date</option><option>select</option></select></label>
          <label>Options (comma separated) <input name="options" /></label>
          <button>Add field</button>
        </form>
      )}
    </UserShell>
  );
}
