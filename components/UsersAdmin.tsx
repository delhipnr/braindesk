"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { resetPassword, setScope } from "@/app/actions-admin";
import { isPrivileged, ROLES } from "@/lib/roles";

type Row = { id: string; username: string; name: string; email: string; role: string };

const options = (isRoot: boolean) => Object.entries(ROLES).filter(([value]) => isRoot || !isPrivileged(value))
  .map(([value, label]) => <option key={value} value={value}>{label}</option>);

type Node = { id: number; name: string; type: string };

export default function UsersAdmin({ users, nodes, isRoot }: { users: (Row & { scope: number | null })[]; nodes: Node[]; isRoot: boolean }) {
  const router = useRouter();
  const [message, setMessage] = useState("");

  async function call(method: string, body: unknown, done: string) {
    const response = await fetch("/api/admin/users", {
      method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    setMessage(response.ok ? done : ((await response.json().catch(() => ({}))).error ?? "Request failed"));
    router.refresh();
    return response.ok;
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (await call("POST", Object.fromEntries(new FormData(form)), "User created.")) form.reset();
  }

  return (
    <section className="panel">
      <p role="status" className="note">{message}</p>
      <table>
        <thead><tr><th>Username</th><th>Name</th><th>Email</th><th>Role</th><th>Site scope</th><th>Reset password</th></tr></thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td>{u.username}</td><td>{u.name}</td><td>{u.email}</td>
              <td>
                {isRoot || !isPrivileged(u.role) ? (
                  <select aria-label={`Role for ${u.username}`} value={u.role}
                    onChange={(e) => call("PATCH", { id: u.id, role: e.target.value }, "Role changed.")}>{options(isRoot)}</select>
                ) : ROLES[u.role as keyof typeof ROLES]}
              </td>
              <td>
                <form action={setScope}><input type="hidden" name="id" value={u.id} />
                  <select name="node" aria-label={`Scope for ${u.username}`} defaultValue={u.scope ?? ""} onChange={(e) => e.target.form?.requestSubmit()}>
                    <option value="">All sites</option>
                    {nodes.map((n) => <option key={n.id} value={n.id}>{n.type}: {n.name}</option>)}
                  </select></form>
              </td>
              <td>
                {isRoot || !isPrivileged(u.role) ? <form action={resetPassword} className="inline"><input type="hidden" name="id" value={u.id} />
                  <input name="password" type="password" required minLength={12} placeholder="Temporary password" aria-label={`Temporary password for ${u.username}`} autoComplete="new-password" />
                  <button>Reset</button></form> : "Root only"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>Add user</h2>
      <form className="inline" onSubmit={create}>
        <label>Username <input name="username" required autoComplete="off" /></label>
        <label>Name <input name="name" required autoComplete="off" /></label>
        <label>Email <input name="email" type="email" required autoComplete="off" /></label>
        <label>Password <input name="password" type="password" required minLength={12} autoComplete="new-password" /></label>
        <label>Role <select name="role" defaultValue="readonly">{options(isRoot)}</select></label>
        <button type="submit">Add user</button>
      </form>
    </section>
  );
}
