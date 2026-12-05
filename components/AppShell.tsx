import type { ReactNode } from "react";
import StatusBar from "./StatusBar";
import ThemePicker from "./ThemePicker";

type NavLink = { label: string; href: string };

// One layout for before and after login. Callers pass only the links the viewer may see.
export default function AppShell({
  title,
  nav,
  side,
  notifications,
  children,
}: {
  title: string;
  nav: NavLink[];
  side: ReactNode;
  notifications: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="shell">
      <header className="navbar">
        <a href="/" className="brand"><strong>BrainDesk</strong></a>
        <nav aria-label="Main navigation">
          {nav.map((link) => (
            <a key={link.href} href={link.href}>{link.label}</a>
          ))}
        </nav>
      </header>
      <div className="topbar" role="region" aria-label="Page context">
        <h1>{title}</h1>
        <div className="notifications" aria-label="Notifications">{notifications}</div>
      </div>
      <aside className="sidebar" aria-label="Sidebar">{side}</aside>
      <main className="content">{children}</main>
      <div className="bottombar">
        <ThemePicker />
        <StatusBar />
      </div>
    </div>
  );
}
