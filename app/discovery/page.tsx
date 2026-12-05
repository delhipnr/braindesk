import { importJson } from "@/app/actions-sites";
import UserShell from "@/components/UserShell";
import { guard } from "@/lib/guard";

const SAMPLE = `[{"device":"del-sw-01","site":"DEL1","vendor":"SampleVendor","family":"Switch","os":"SampleOS 1","version":"1.0(1)","observed_at":"2026-12-01T10:00:00Z"}]`;

export default async function Page({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const user = await guard("work.write");
  return (
    <UserShell user={user} title="Discovery import" msg={(await searchParams).msg}>
      <form action={importJson} className="stack">
        <label htmlFor="json">Device observations (JSON array). &quot;site&quot; is the site code or exact name; leave it out to put the device in the discovered profile.</label>
        <textarea id="json" name="json" rows={12} required placeholder={SAMPLE} />
        <button>Import</button>
      </form>
    </UserShell>
  );
}
