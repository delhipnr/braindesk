import { saveModel } from "@/app/actions-models";
import UserShell from "@/components/UserShell";
import { db } from "@/lib/db";
import { guard } from "@/lib/guard";
import { can } from "@/lib/roles";

const FILE = <input type="file" name="photo" accept="image/png,image/jpeg,image/webp" />;

export default async function Page({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const user = await guard();
  const rows = (await db().query("SELECT * FROM device_model ORDER BY vendor, family, model")).rows;
  const write = can(user.role, "work.write");
  return (
    <UserShell user={user} title="Model library" msg={(await searchParams).msg}>
      <p>Photos appear on site diagrams. Upload only pictures you are allowed to use (PNG, JPG or WebP, up to 600 KB).</p>
      {write && (
        <form className="inline card" action={saveModel} aria-label="Add model">
          <label>Vendor <input name="vendor" list="vendors" required /></label>
          <datalist id="vendors">{[...new Set(rows.map((r) => r.vendor))].map((v) => <option key={v}>{v}</option>)}</datalist>
          <label>Family <input name="family" /></label>
          <label>Model <input name="model" required /></label>
          <label>Photo {FILE}</label>
          <button>Add model</button>
        </form>
      )}
      <ul className="models">{rows.map((r) => (
        <li key={r.id} className="card">
          {r.photo ? <img src={r.photo} alt={`${r.vendor} ${r.model}`} /> : <div className="nophoto">No photo yet</div>}
          <strong>{r.vendor} {r.model}</strong><span className="note">{r.family}</span>
          {write && <form action={saveModel} aria-label={`Photo for ${r.vendor} ${r.model}`}><input type="hidden" name="id" value={r.id} />{FILE}<button className="link">Upload photo</button></form>}
        </li>
      ))}</ul>
    </UserShell>
  );
}
