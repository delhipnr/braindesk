import { requestAccess } from "@/app/actions-public";
import Public from "@/components/Public";
import { ROLES } from "@/lib/roles";

export default async function Page({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  return (
    <Public title="Request access" msg={(await searchParams).msg}>
      <form className="login" action={requestAccess}>
        <label>Name <input name="name" required /></label>
        <label>Team <input name="team" required /></label>
        <label>Email <input name="email" type="email" required /></label>
        <label>Reason <input name="reason" required /></label>
        <label>Requested level <select name="level" defaultValue="readonly">
          {Object.entries(ROLES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select></label>
        <button>Send request</button>
      </form>
    </Public>
  );
}
