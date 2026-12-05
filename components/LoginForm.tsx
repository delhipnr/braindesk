"use client";

import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { roleSentence, type Role } from "@/lib/roles";

type Greeting = { name: string; role: Role };

const send = (url: string, method: string, body: unknown) =>
  fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export default function LoginForm() {
  const [username, setUsername] = useState("");
  const [greeting, setGreeting] = useState<Greeting | null>(null);
  const [message, setMessage] = useState("");
  const [phase, setPhase] = useState<"form" | "busy" | "entering">("form");

  const [handoff, setHandoff] = useState(false); // username pulse, then password lights
  const password = useRef<HTMLInputElement>(null);
  const indicator = useRef<HTMLSpanElement>(null);
  const lastKey = useRef(0); // keystroke timing stays in memory only: never stored or sent

  function usernameEnter(event: KeyboardEvent) {
    if (event.key !== "Enter" || !username.trim()) return;
    event.preventDefault();
    password.current?.focus();
  }

  // Faster typing gives a shorter, quicker pulse. Paste and autofill do not type keys.
  function pulseKey(event: KeyboardEvent) {
    if (event.key.length !== 1 || event.ctrlKey || event.metaKey) return;
    const gap = event.timeStamp - lastKey.current;
    lastKey.current = event.timeStamp;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    indicator.current?.getAnimations().forEach((a) => a.cancel());
    indicator.current?.animate(
      [{ opacity: 1, transform: "scale(1.5)" }, { opacity: 0.25, transform: "scale(1)" }],
      { duration: Math.min(600, Math.max(160, gap)), easing: "ease-out" },
    );
  }

  async function greet() {
    if (!username.trim()) return;
    const response = await send("/api/greeting", "POST", { username: username.trim() }).catch(() => null);
    if (response?.ok) setGreeting((await response.json()).greeting);
  }

  async function forget() {
    await send("/api/device", "DELETE", { username: username.trim() });
    setGreeting(null);
    setMessage("This device no longer remembers that profile.");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPhase("busy");
    setMessage("");
    const response = await send("/api/auth/sign-in/username", "POST", {
      username: username.trim(), password: data.get("password"),
    }).catch(() => null);
    if (!response?.ok) {
      setPhase("form");
      setMessage(
        response?.status === 429 ? (await response.json()).error
        : response && response.status < 500 ? "Wrong username or password."
        : "Sign-in is unavailable right now.",
      );
      return;
    }
    if ((await response.json()).recovery) return window.location.assign("/recovery");
    if (data.get("remember")) await send("/api/device", "POST", {});
    const me = await fetch("/api/me").then((r) => r.json());
    setGreeting(me.user);
    setPhase("entering");
    setTimeout(() => window.location.assign("/"), 1600);
  }

  if (phase === "entering" && greeting) {
    return (
      <div className="login welcome" role="status">
        <div className="pulse" aria-hidden="true" />
        <h2>Welcome, {greeting.name}</h2>
        <p>{roleSentence(greeting.role)}</p>
      </div>
    );
  }

  return (
    <form className="login console" onSubmit={submit} method="post">
      <h2>Sign in</h2>
      <label htmlFor="username">Username</label>
      <div className={handoff ? "field pulsing" : "field"}>
        <input id="username" name="username" autoComplete="username" required autoFocus value={username}
          onChange={(e) => { setUsername(e.target.value); setGreeting(null); setHandoff(false); }}
          onKeyDown={usernameEnter} onBlur={() => setHandoff(!!username.trim())} />
      </div>
      {greeting && (
        <div className="greeting" role="status">
          <strong>Welcome, {greeting.name}</strong>
          <span>{roleSentence(greeting.role)}</span>
          <button type="button" className="link" onClick={forget}>Forget this device</button>
        </div>
      )}
      <label htmlFor="password">Password</label>
      <div className="password-row">
        <div className={handoff ? "field lit" : "field"}>
          <input ref={password} id="password" name="password" type="password" autoComplete="current-password"
            required onFocus={greet} onKeyDown={pulseKey} />
        </div>
        <span ref={indicator} className="key-pulse" data-testid="key-pulse" aria-hidden="true" />
      </div>
      <label className="check"><input type="checkbox" name="remember" /> Remember my profile (personal device only)</label>
      <button type="submit" disabled={phase === "busy"}>{phase === "busy" ? "Signing in…" : "Sign in"}</button>
      <p role="status" className="note">{message}</p>
      <p className="note">Forgot password? Ask your administrator. · <a href="/request-access">Request access</a></p>
    </form>
  );
}
