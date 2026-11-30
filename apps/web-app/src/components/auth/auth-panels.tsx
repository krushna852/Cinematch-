"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiRequestError, apiWrite, getSession } from "@/lib/client/api";

const PERSONAS = [
  ["member", "Member (no admin role)"],
  ["super_admin", "Super admin"],
  ["analyst", "Analyst"],
  ["moderator", "Moderator"],
  ["content_admin", "Content admin"],
  ["ml_admin", "ML admin"],
] as const;

/** Rendered only when AUTH_PROVIDER=dev-mock (never in production). Clearly NOT real authentication. */
export function DevMockLogin() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const login = async (persona: string) => {
    setBusy(true);
    setErr("");
    try {
      await getSession();
      const r = await fetch("/api/dev/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ persona }),
      });
      if (!r.ok) throw new Error("login failed");
      await getSession(true);
      new BroadcastChannel("cm-auth").postMessage("login");
      router.push(persona === "member" ? "/profile" : "/admin");
      router.refresh();
    } catch {
      setErr("Local test sign-in failed.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel mt-6 border-dashed p-5" aria-labelledby="dm" data-testid="dev-mock">
      <h2 id="dm" className="font-semibold">Local test sign-in <span className="chip ml-2">dev-mock · not real authentication</span></h2>
      <p className="mt-1 text-sm text-ink-2">For local testing of roles, sessions and guest merge only. Disabled in production builds.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {PERSONAS.map(([p, label]) => (
          <button key={p} type="button" disabled={busy} className="btn btn-secondary text-sm" onClick={() => login(p)}>
            {label}
          </button>
        ))}
      </div>
      {err ? <p role="alert" className="mt-2 text-coral-text">{err}</p> : null}
    </section>
  );
}

export function SignOutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const out = async (all: boolean) => {
    setBusy(true);
    try {
      await apiWrite(`/api/auth/logout${all ? "?all=1" : ""}`, "POST");
      await getSession(true);
      new BroadcastChannel("cm-auth").postMessage("logout");
      router.push("/");
      router.refresh();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap gap-2">
      <button className="btn btn-secondary" disabled={busy} onClick={() => out(false)}>Sign out</button>
      <button className="btn btn-ghost" disabled={busy} onClick={() => window.confirm("Sign out of all devices?") && out(true)}>Sign out of all devices</button>
    </div>
  );
}

export function PrivacyControls() {
  const [msg, setMsg] = useState("");
  const clear = async () => {
    if (!window.confirm("Clear your activity, watchlist, ratings and history? This cannot be undone.")) return;
    try {
      await apiWrite("/api/me/history", "DELETE");
      setMsg("Your data was cleared.");
    } catch (e) {
      setMsg(e instanceof ApiRequestError ? e.message : "Could not clear data.");
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-3">
      <a className="btn btn-secondary" href="/api/me/export" download>Download my data (JSON)</a>
      <button className="btn btn-danger" onClick={clear}>Clear my activity</button>
      <span role="status" aria-live="polite" className="text-sm text-primary">{msg}</span>
    </div>
  );
}
