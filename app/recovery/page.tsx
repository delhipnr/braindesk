import { cookies } from "next/headers";
import { setPassword } from "@/app/actions-public";
import Public from "@/components/Public";
import { db } from "@/lib/db";
import { sha } from "@/lib/mail";

export default async function Page({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const token = (await cookies()).get("bd_recovery")?.value ?? "";
  const open = (await db().query(`SELECT 1 FROM auth_link WHERE token_hash=$1 AND purpose='recovery' AND used_at IS NULL AND expires_at > now()`, [sha(token)])).rowCount;
  return (
    <Public title="Choose a new password" msg={(await searchParams).msg}>
      {open ? (
        <form className="login" action={setPassword}>
          <p>Your administrator reset your password. Choose your own now.</p>
          <label>New password <input name="password" type="password" minLength={12} required autoComplete="new-password" /></label>
          <label>Repeat password <input name="repeat" type="password" minLength={12} required autoComplete="new-password" /></label>
          <button>Save password</button>
        </form>
      ) : <p>Sign in to continue.</p>}
    </Public>
  );
}
