import type { Metadata } from "next";
import Link from "next/link";
import { UserRound } from "lucide-react";
import { PageIntro } from "@/components/layout/page-intro";
import { PrivacyControls, SignOutButton } from "@/components/auth/auth-panels";
import { getIdentity } from "@/lib/security/identity";
import { getRepo } from "@/lib/store/backend";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const id = await getIdentity();
  const repo = getRepo();
  const count = id.subject ? await repo.eventCount(id.subject) : 0;
  return (
    <div className="mx-auto max-w-2xl">
      <PageIntro title="Profile & privacy" icon={<UserRound size={23} />}>Manage your library, account and activity.</PageIntro>
      <section className="panel mt-6 p-5" aria-labelledby="who">
        <h2 id="who" className="font-semibold">Who you are</h2>
        <p className="mt-2 text-ink-2" data-testid="identity-kind">
          {id.kind === "user" ? `Signed in as ${id.userId}` : id.kind === "guest" ? "Browsing as a guest. Your clicks personalise this device only." : "No activity recorded yet."}
        </p>
        <p className="mt-1 text-sm text-ink-3">{count} recorded interactions.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          {id.kind === "user" ? <SignOutButton /> : <Link href="/signin" className="btn btn-primary">Sign in</Link>}
          {id.roles.length ? <Link href="/admin" className="btn btn-secondary">Admin</Link> : null}
        </div>
      </section>
      <section className="panel mt-6 p-5" aria-labelledby="lib">
        <h2 id="lib" className="font-semibold">Your library</h2>
        <div className="mt-3 flex flex-wrap gap-3">
          <Link href="/watchlist" className="btn btn-secondary">Watchlist</Link>
          <Link href="/history" className="btn btn-secondary">Watched &amp; ratings</Link>
        </div>
      </section>
      <section className="panel mt-6 p-5" aria-labelledby="priv">
        <h2 id="priv" className="font-semibold">Your data</h2>
        <p className="mb-3 mt-1 text-sm text-ink-2">First-party only: no third-party analytics, no IP addresses stored.</p>
        <PrivacyControls />
      </section>
    </div>
  );
}
