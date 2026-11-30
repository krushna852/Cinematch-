"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiRequestError, apiWrite } from "@/lib/client/api";

const ROLES = ["super_admin", "content_admin", "ml_admin", "analyst", "moderator"] as const;

export function RoleManager() {
  const router = useRouter();
  const [userId, setUserId] = useState("");
  const [role, setRole] = useState<(typeof ROLES)[number]>("analyst");
  const [msg, setMsg] = useState("");
  const act = async (method: "POST" | "DELETE") => {
    if (method === "DELETE" && !window.confirm(`Revoke ${role} from ${userId}?`)) return;
    try {
      await apiWrite("/api/admin/roles", method, { userId, role });
      setMsg(method === "POST" ? "Role granted (audited)." : "Role revoked (audited).");
      router.refresh();
    } catch (e) {
      setMsg(e instanceof ApiRequestError ? e.message : "Failed.");
    }
  };
  return (
    <form className="panel mt-6 grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-[1fr_200px_auto]" onSubmit={(e) => e.preventDefault()} aria-label="Manage roles">
      <label className="text-sm text-ink-2">
        User id
        <input className="input mt-1" value={userId} onChange={(e) => setUserId(e.target.value)} maxLength={64} required />
      </label>
      <label className="text-sm text-ink-2">
        Role
        <select className="input mt-1" value={role} onChange={(e) => setRole(e.target.value as typeof role)}>
          {ROLES.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      </label>
      <div className="flex gap-2 self-end sm:col-span-2 xl:col-span-1">
        <button className="btn btn-primary flex-1" disabled={!userId} onClick={() => act("POST")}>
          Grant
        </button>
        <button className="btn btn-danger flex-1" disabled={!userId} onClick={() => act("DELETE")}>
          Revoke
        </button>
      </div>
      <p role="status" aria-live="polite" className="text-sm text-primary sm:col-span-2 xl:col-span-3">
        {msg}
      </p>
    </form>
  );
}
