import type { Metadata } from "next";
import { setPassword } from "@/app/actions-public";
import Public from "@/components/Public";

export const metadata: Metadata = { referrer: "no-referrer" };

export default async function Page({ searchParams }: { searchParams: Promise<{ msg?: string; token?: string }> }) {
  const { msg, token } = await searchParams;
  return (
    <Public title="Set password" msg={msg}>
      <form className="login" action={setPassword}>
        <input type="hidden" name="token" value={token ?? ""} />
        <label>New password <input name="password" type="password" minLength={12} required autoComplete="new-password" /></label>
        <label>Repeat password <input name="repeat" type="password" minLength={12} required autoComplete="new-password" /></label>
        <button>Save password</button>
      </form>
    </Public>
  );
}
