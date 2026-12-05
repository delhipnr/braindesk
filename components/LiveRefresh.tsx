"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// Re-reads the server page while the tab is visible.
export default function LiveRefresh({ seconds = 15 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === "visible" && router.refresh(), seconds * 1000);
    return () => clearInterval(timer);
  }, [router, seconds]);
  return null;
}
