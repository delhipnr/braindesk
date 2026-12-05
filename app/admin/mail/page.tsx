import { readdir, readFile } from "node:fs/promises";
import UserShell from "@/components/UserShell";
import { guard } from "@/lib/guard";
import { mailDir } from "@/lib/mail";

// Development inbox, used only while SMTP_URL is not set.
export default async function Page() {
  const user = await guard("users.manage");
  const files = process.env.SMTP_URL ? [] : (await readdir(mailDir()).catch(() => [])).sort().reverse().slice(0, 30);
  const mails = await Promise.all(files.map((f) => readFile(`${mailDir()}/${f}`, "utf8")));
  return (
    <UserShell user={user} title="Dev mail inbox">
      {mails.length === 0 && <p>No local mail.</p>}
      {mails.map((m, i) => <pre className="card" key={i}>{m}</pre>)}
    </UserShell>
  );
}
