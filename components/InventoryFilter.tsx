"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

// Live filter bar: typing or choosing updates the address (and the table) without a Search button.
export default function InventoryFilter({ q, size, children }: { q: string; size: number; children?: React.ReactNode }) {
  const router = useRouter();
  const params = useSearchParams();
  const [busy, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => { // "/" jumps to the search box
    const key = (e: KeyboardEvent) => { if (e.key === "/" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement)) { e.preventDefault(); document.getElementById("inv-search")?.focus(); } };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  }, []);
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value); else next.delete(key);
    next.delete("page"); next.delete("msg");
    start(() => router.replace(`/inventory?${next.toString()}`, { scroll: false }));
  };
  return (
    <div className="filterbar" role="search">
      <input type="search" defaultValue={q} placeholder="Search name, model, serial, IP, OS …  (press / to focus)" aria-label="Search inventory"
        onChange={(e) => { clearTimeout(timer.current); const v = e.target.value; timer.current = setTimeout(() => set("q", v.trim()), 250); }} id="inv-search" />
      <label>Rows <select defaultValue={String(size)} onChange={(e) => set("size", e.target.value)}>{[25, 50, 100, 200].map((n) => <option key={n}>{n}</option>)}</select></label>
      {children}
      <span className={busy ? "spin on" : "spin"} aria-live="polite">{busy ? "Updating…" : ""}</span>
    </div>
  );
}
