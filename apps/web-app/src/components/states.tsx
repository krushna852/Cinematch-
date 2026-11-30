import Link from "next/link";
import { AlertTriangle, Film, WifiOff } from "lucide-react";
import type { ReactNode } from "react";

export function StatePanel({ icon, title, children, action, page = false }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode; page?: boolean }) {
  const Heading = page ? "h1" : "h2";
  return (
    <section className="panel state-card">
      <div className="state-icon">{icon ?? <Film aria-hidden />}</div>
      <Heading className="font-display text-2xl font-semibold">{title}</Heading>
      {children ? <div className="mt-2 text-ink-2">{children}</div> : null}
      {action ? <div className="mt-5 flex flex-wrap justify-center gap-3">{action}</div> : null}
    </section>
  );
}

export function EmptyState({ title, message, href = "/", cta = "Browse popular films" }: { title: string; message: string; href?: string; cta?: string }) {
  return (
    <StatePanel title={title} action={<Link href={href} className="btn btn-primary">{cta}</Link>}>
      {message}
    </StatePanel>
  );
}

export function SetupNeeded({ reason }: { reason: string }) {
  // Operator detail (paths, commands) is for development only; visitors in production get a plain notice.
  const production = process.env.APP_ENV === "production";
  return (
    <StatePanel page icon={<AlertTriangle aria-hidden />} title={production ? "Catalogue temporarily unavailable" : "Catalogue not found"}>
      <p className="text-sm">{production ? "The film catalogue could not be loaded. Please try again in a few minutes." : reason}</p>
    </StatePanel>
  );
}

export function OfflineNotice() {
  return (
    <StatePanel page icon={<WifiOff aria-hidden />} title="You are offline">
      Reconnect to keep browsing. Pages you already opened may still be available.
    </StatePanel>
  );
}
