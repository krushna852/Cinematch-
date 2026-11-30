"use client";
import { useEffect, type ReactNode } from "react";
import { getSession } from "@/lib/client/api";

/**
 * Warms the first-party session (guest cookie + CSRF token) and keeps tabs in sync after login/logout.
 * Animations are CSS-only for now; reduced motion is honoured globally in globals.css (ADR-015).
 */
export function SessionBootstrap({ children }: { children: ReactNode }) {
  useEffect(() => {
    void getSession().catch(() => {});
    const ch = "BroadcastChannel" in window ? new BroadcastChannel("cm-auth") : null;
    if (ch) ch.onmessage = () => void getSession(true).catch(() => {});
    return () => ch?.close();
  }, []);
  return <>{children}</>;
}
