"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiRequestError, apiWrite } from "@/lib/client/api";

type Flag = { key: string; enabled: boolean; default: boolean; description: string; where: string; overridden: boolean };

export function FlagToggles({ flags }: { flags: Flag[] }) {
  const router = useRouter();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const toggle = async (f: Flag) => {
    setBusy(f.key);
    try {
      await apiWrite("/api/admin/flags", "PUT", { key: f.key, enabled: !f.enabled });
      setMsg(`${f.key} is now ${f.enabled ? "off" : "on"} (audited).`);
      router.refresh();
    } catch (e) {
      setMsg(e instanceof ApiRequestError ? e.message : "Failed.");
    } finally {
      setBusy(null);
    }
  };
  return (
    <div>
      <ul className="space-y-3">
        {flags.map((f) => (
          <li key={f.key} className="panel flex flex-wrap items-center justify-between gap-3 p-4" data-testid={`flag-${f.key}`}>
            <div className="min-w-0">
              <p className="font-mono text-sm">{f.key}</p>
              <p className="text-sm text-ink-2">{f.description}</p>
              <p className="text-xs text-ink-3">
                Read by {f.where}. Default {f.default ? "on" : "off"}
                {f.overridden ? ", overridden" : ""}.
              </p>
            </div>
            <button type="button" role="switch" aria-checked={f.enabled} aria-label={`${f.key} ${f.enabled ? "on" : "off"}`} disabled={busy === f.key} onClick={() => toggle(f)} className="btn btn-secondary min-w-20">
              {f.enabled ? "On" : "Off"}
            </button>
          </li>
        ))}
      </ul>
      <p role="status" aria-live="polite" className="mt-3 text-sm text-primary">
        {msg}
      </p>
    </div>
  );
}

export function AnnouncementForm({ initial }: { initial: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [msg, setMsg] = useState("");
  const save = async () => {
    try {
      await apiWrite("/api/admin/settings", "PUT", { key: "announcement", value });
      setMsg(value.trim() ? "Announcement published (audited)." : "Announcement cleared (audited).");
      router.refresh();
    } catch (e) {
      setMsg(e instanceof ApiRequestError ? e.message : "Failed.");
    }
  };
  return (
    <form className="space-y-3" onSubmit={(e) => (e.preventDefault(), void save())} aria-label="Site announcement">
      <label className="block text-sm text-ink-2">
        Site announcement (plain text, up to 200 characters; leave empty to remove)
        <input className="input mt-1" value={value} maxLength={200} onChange={(e) => setValue(e.target.value)} />
      </label>
      <button className="btn btn-primary" type="submit">
        Save
      </button>
      <p role="status" aria-live="polite" className="text-sm text-primary">
        {msg}
      </p>
    </form>
  );
}

export function ErasePanel() {
  const router = useRouter();
  const [userId, setUserId] = useState("");
  const [word, setWord] = useState("");
  const [msg, setMsg] = useState("");
  const erase = async () => {
    if (!window.confirm(`Permanently erase all behavioural data for ${userId}? This cannot be undone.`)) return;
    try {
      const r = await apiWrite<{ deleted: Record<string, number> }>("/api/admin/users", "DELETE", { userId, confirm: word });
      setMsg(`Erased: ${Object.entries(r.deleted).map(([t, n]) => `${t} ${n}`).join(", ")} (audited).`);
      setUserId("");
      setWord("");
      router.refresh();
    } catch (e) {
      setMsg(e instanceof ApiRequestError ? e.message : "Failed.");
    }
  };
  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => (e.preventDefault(), void erase())} aria-label="Erase user data">
      <label className="text-sm text-ink-2">
        User id
        <input className="input mt-1" value={userId} onChange={(e) => setUserId(e.target.value)} maxLength={64} required />
      </label>
      <label className="text-sm text-ink-2">
        Type ERASE to confirm
        <input className="input mt-1" value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" required />
      </label>
      <button className="btn btn-danger sm:col-span-2" type="submit" disabled={!userId || word !== "ERASE"}>
        Erase this user&apos;s data
      </button>
      <p role="status" aria-live="polite" className="text-sm text-primary sm:col-span-2">
        {msg}
      </p>
    </form>
  );
}

/** Retention purge: deletes idle guest data, long-expired sessions and old rate-limit windows. Typed confirmation; the server audits it. */
export function RetentionPanel() {
  const router = useRouter();
  const [word, setWord] = useState("");
  const [msg, setMsg] = useState("");
  const run = async () => {
    try {
      const r = await apiWrite<{ deleted: Record<string, number> }>("/api/admin/maintenance", "POST", { confirm: word });
      setMsg(`Purged: ${Object.entries(r.deleted).map(([t, n]) => `${t} ${n}`).join(", ")} (audited).`);
      setWord("");
      router.refresh();
    } catch (e) {
      setMsg(e instanceof ApiRequestError ? e.message : "Failed.");
    }
  };
  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => (e.preventDefault(), void run())} aria-label="Run retention purge">
      <p className="text-sm text-ink-2 sm:col-span-2">
        Deletes guest profiles idle for more than 180 days (with their events, lists, ratings and feedback), sessions expired or revoked more than 7 days ago, and rate-limit
        windows older than 2 hours. Signed-in users&apos; data, roles and the audit log are never touched.
      </p>
      <label className="text-sm text-ink-2">
        Type PURGE to confirm
        <input className="input mt-1" value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" required />
      </label>
      <button className="btn btn-danger self-end" type="submit" disabled={word !== "PURGE"}>
        Run retention purge
      </button>
      <p role="status" aria-live="polite" className="text-sm text-primary sm:col-span-2">
        {msg}
      </p>
    </form>
  );
}
