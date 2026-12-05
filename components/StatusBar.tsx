"use client";

import { useEffect, useState } from "react";
import { readClientInfo, type ClientInfo } from "@/lib/client-info";

type Status = "Checking" | "Healthy" | "Unavailable";
type Health = { backend: Status; database: Status; checkedAt: Date | null };

const CHECK_EVERY_MS = 15000;

function useClientInfo() {
  const [info, setInfo] = useState<ClientInfo | null>(null);
  useEffect(() => {
    const update = () => setInfo(readClientInfo());
    update();
    window.addEventListener("resize", update);
    window.addEventListener("languagechange", update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("languagechange", update);
    };
  }, []);
  return info;
}

function useHealth() {
  const [health, setHealth] = useState<Health>({ backend: "Checking", database: "Checking", checkedAt: null });
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      let next: Health;
      try {
        const response = await fetch("/api/health", { cache: "no-store", signal: AbortSignal.timeout(6000) });
        if (!response.ok) throw new Error();
        const body = await response.json();
        next = {
          backend: "Healthy",
          database: body.database === "healthy" ? "Healthy" : "Unavailable",
          checkedAt: new Date(),
        };
      } catch {
        // Without the backend the database cannot be confirmed either.
        next = { backend: "Unavailable", database: "Unavailable", checkedAt: new Date() };
      }
      if (stopped) return;
      setHealth(next);
      timer = setTimeout(check, CHECK_EVERY_MS);
    }
    check();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);
  return health;
}

function Item({ label, value, state }: { label: string; value: string; state?: Status }) {
  return (
    <div className="status-item">
      <dt>{label}</dt>
      <dd data-testid={label} className={state && `state-${state.toLowerCase()}`}>{value}</dd>
    </div>
  );
}

export default function StatusBar() {
  const info = useClientInfo();
  const health = useHealth();
  const client = (key: keyof ClientInfo) => info?.[key] ?? "Checking";

  return (
    <footer className="statusbar" aria-label="Status bar">
      <dl>
        <Item label="Browser" value={client("browser")} />
        <Item label="Platform" value={client("platform")} />
        <Item label="Language" value={client("language")} />
        <Item label="Timezone" value={client("timezone")} />
        <Item label="Viewport" value={client("viewport")} />
        <Item label="Backend" value={health.backend} state={health.backend} />
        <Item label="Database" value={health.database} state={health.database} />
        <Item label="Last check" value={health.checkedAt?.toLocaleTimeString() ?? "Checking"} />
      </dl>
    </footer>
  );
}
