"use client";

import { useState } from "react";

const json = { "Content-Type": "application/json" };

export default function SessionActions() {
  const [note, setNote] = useState("");
  return (
    <>
      <span role="status">{note}</span>
      <button className="link" onClick={async () => {
        await fetch("/api/device", { method: "DELETE", headers: json, body: "{}" });
        setNote("Device forgotten.");
      }}>Forget this device</button>
      <button className="link" onClick={async () => {
        await fetch("/api/auth/sign-out", { method: "POST", headers: json, body: "{}" });
        window.location.assign("/");
      }}>Sign out</button>
    </>
  );
}
