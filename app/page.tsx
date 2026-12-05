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
          <h2>Welcome, {user.name}</h2>
          <p>{roleSentence(user.role)}. Start at <a href="/work">My Desk</a>.</p>
          <Overview user={user} />
        </section>
      </UserShell>
    );
  }
  return <Public title="Sign in" msg={msg}><LoginForm /></Public>;
}
