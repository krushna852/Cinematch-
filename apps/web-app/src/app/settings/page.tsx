import type { Metadata } from "next";
import Link from "next/link";
import { InstallButton } from "@/components/layout/app-install";
import { PageIntro } from "@/components/layout/page-intro";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageIntro title="Settings" />

      <section className="panel p-5" aria-labelledby="s-data">
        <h2 id="s-data" className="font-display text-lg font-semibold">Your data</h2>
        <p className="mt-1 text-sm text-ink-2">Export everything we hold for you, or clear your history and reset your recommendations.</p>
        <Link href="/profile" className="btn btn-secondary mt-3 inline-flex">Privacy controls on your profile</Link>
      </section>

      <section className="panel p-5" aria-labelledby="s-display">
        <h2 id="s-display" className="font-display text-lg font-semibold">Display</h2>
        <p className="mt-1 text-sm text-ink-2">Animations follow your device&apos;s &ldquo;reduce motion&rdquo; setting automatically. CineMatch AI uses one dark theme.</p>
      </section>

      <section className="panel p-5" aria-labelledby="s-install">
        <h2 id="s-install" className="font-display text-lg font-semibold">Install the app</h2>
        <p className="my-3 text-sm text-ink-2">Open CineMatch from your home screen or desktop. Personal pages require a connection.</p>
        <InstallButton />
      </section>
    </div>
  );
}
