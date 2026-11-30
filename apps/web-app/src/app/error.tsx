"use client";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { StatePanel } from "@/components/states";

export default function ErrorBoundary({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <StatePanel page
      icon={<AlertTriangle aria-hidden />}
      title="Something went wrong"
      action={
        <>
          <button className="btn btn-primary" onClick={reset}>Retry</button>
          <Link href="/" className="btn btn-secondary">Go home</Link>
        </>
      }
    >
      We couldn’t load this page. {error.digest ? <span className="text-xs text-ink-3">Reference: {error.digest}</span> : null}
    </StatePanel>
  );
}
