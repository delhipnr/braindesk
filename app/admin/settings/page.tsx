import { removeLogo, uploadLogo } from "@/app/actions-settings";
import UserShell from "@/components/UserShell";
import { db } from "@/lib/db";
import { guard } from "@/lib/guard";
import { getLogo } from "@/lib/settings";

export default async function Page({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const user = await guard("settings.manage");
  const logo = await getLogo();
  const custom = (await db().query("SELECT 1 FROM app_setting WHERE key='logo'")).rowCount;
  return (
    <UserShell user={user} title="Settings & export" msg={(await searchParams).msg}>
      <h2>Diagram logo</h2>
      <p>Any company logo (PNG, JPG or WebP, up to 600 KB). It prints in the corner of every site diagram.</p>
      {logo ? <p><img src={logo} alt="Current logo" style={{ maxWidth: 220, maxHeight: 90, background: "#fff", padding: 6, borderRadius: 6 }} /></p> : <p>No logo yet.</p>}
      <form className="inline" action={uploadLogo} aria-label="Upload logo">
        <label>Logo file <input name="logo" type="file" accept="image/png,image/jpeg,image/webp" required /></label>
        <button>Upload logo</button>
      </form>
      {custom ? <form action={removeLogo}><button>Remove logo</button></form> : null}
      <h2>Export data</h2>
      <p>One click. Sites, inventory (with discovered edges and their addresses), diagrams, models, work and users (no passwords). Orchestrator passwords are never exported.</p>
      <p><a className="btn" href="/api/export" download>Download everything (JSON)</a> <a className="btn" href="/api/export?what=inventory" download>Download inventory (CSV)</a></p>
    </UserShell>
  );
}
