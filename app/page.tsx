import Overview from "@/components/Overview";
import Public from "@/components/Public";
import LoginForm from "@/components/LoginForm";
import UserShell from "@/components/UserShell";
import { currentUser } from "@/lib/access";
import { roleSentence } from "@/lib/roles";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { msg } = await searchParams;
  // If the database is down the public shell must still load.
  const user = await currentUser().catch(() => null);
  if (user) {
    return (
      <UserShell user={user} title="Home" msg={msg}>
        <section className="panel">
          <div className="hello"><div><h2>Welcome back, {user.name}</h2>
            <p className="note">{roleSentence(user.role)} · {new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p></div>
            <div className="quick"><a className="btn" href="/inventory">Inventory</a><a className="btn ghost" href="/work">My Desk</a><a className="btn ghost" href="/telemetry">Telemetry</a></div></div>
          <Overview user={user} />
        </section>
      </UserShell>
    );
  }
  return <Public title="Sign in" msg={msg}><LoginForm /></Public>;
}
