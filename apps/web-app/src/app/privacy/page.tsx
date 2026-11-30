import { PageIntro } from "@/components/layout/page-intro";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-4 text-ink-2">
      <PageIntro title="Privacy" />
      <p>CineMatch AI stores the films you click, rate, save or hide so it can personalise your feed. Guests are identified by a random first-party cookie; no IP address is stored and no third-party analytics are used.</p>
      <p>You can download or clear everything we hold about you at any time from your <Link className="text-primary underline" href="/profile">profile</Link>.</p>
      <p>Cookies used: <code>cm_gid</code> (guest id, signed, httpOnly) and <code>cm_sid</code> (session, httpOnly, only when signed in).</p>
    </div>
  );
}
