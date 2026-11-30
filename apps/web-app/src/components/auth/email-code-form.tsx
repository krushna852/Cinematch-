"use client";
import { Mail } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ApiRequestError, apiWrite, getSession } from "@/lib/client/api";

type Step = "email" | "code" | "done";
const RESEND_SECONDS = 30;

/** Two-step email sign-in: request a 6-digit code, then enter it. All calls go to this app's own /api (BFF); no provider key is in the browser. */
export function EmailCodeSignIn({ next }: { next: string }) {
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);
  useEffect(() => {
    if (step === "code") codeRef.current?.focus();
  }, [step]);

  const message = (e: unknown, fallback: string) => (e instanceof ApiRequestError ? e.message : fallback);

  const request = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await apiWrite<{ message?: string }>("/api/auth/otp/request", "POST", { email });
      setInfo(r.message ?? "Check your email for a 6-digit code.");
      setStep("code");
      setCooldown(RESEND_SECONDS);
    } catch (e) {
      setError(message(e, "Could not send the code. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await apiWrite<{ next?: string }>("/api/auth/otp/verify", "POST", { email, code, next });
      await getSession(true);
      setStep("done");
      // A full navigation, so every server component re-reads the new session.
      window.location.assign(r.next ?? "/");
    } catch (e) {
      setError(message(e, "Could not verify the code. Try again."));
      setCode("");
      setBusy(false);
    }
  };

  return (
    <section className="panel p-4" aria-labelledby="otp-h" data-testid="email-code">
      <h2 id="otp-h" className="flex items-center gap-2 font-semibold">
        <Mail size={18} aria-hidden /> Continue with email code
      </h2>
      {step === "email" ? (
        <form
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void request();
          }}
        >
          <label className="block text-sm" htmlFor="otp-email">Email address</label>
          <input
            id="otp-email"
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="input w-full"
            aria-describedby={error ? "otp-error" : undefined}
          />
          <button type="submit" className="btn btn-primary w-full" disabled={busy || !email.trim()}>
            {busy ? "Sending..." : "Email me a code"}
          </button>
        </form>
      ) : (
        <form
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void verify();
          }}
        >
          <p role="status" className="text-sm text-ink-2">{info}</p>
          <label className="block text-sm" htmlFor="otp-code">6-digit code sent to {email}</label>
          <input
            id="otp-code"
            ref={codeRef}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            required
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            className="input w-full tracking-[0.4em]"
            aria-describedby={error ? "otp-error" : undefined}
          />
          <button type="submit" className="btn btn-primary w-full" disabled={busy || code.length !== 6}>
            {busy ? "Checking..." : "Sign in"}
          </button>
          <div className="flex flex-wrap gap-2 text-sm">
            <button type="button" className="btn btn-ghost" disabled={busy || cooldown > 0} onClick={() => void request()}>
              {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => {
                setStep("email");
                setCode("");
                setError("");
              }}
            >
              Use a different email
            </button>
          </div>
        </form>
      )}
      {error ? (
        <p id="otp-error" role="alert" className="mt-3 text-coral-text">
          {error}
        </p>
      ) : null}
    </section>
  );
}
