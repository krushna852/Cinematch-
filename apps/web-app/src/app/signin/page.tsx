import type { Metadata } from "next";
import Link from "next/link";
import { LogIn, Mail } from "lucide-react";
import { Brand } from "@/components/layout/brand";
import { DevMockLogin } from "@/components/auth/auth-panels";
import { EmailCodeSignIn } from "@/components/auth/email-code-form";
import { safeNextPath } from "@/lib/auth/insforge-auth";
import { getEnv } from "@/lib/env";

export const metadata: Metadata = { title: "Sign in" };

/** Fixed messages only: the `error` query value is never echoed, so a crafted link cannot put text on the page. */
const ERRORS: Record<string, string> = {
  expired: "That sign-in attempt expired. Please start again.",
  denied: "Sign-in was cancelled.",
  missing_code: "The sign-in response was incomplete. Please start again.",
  missing_verifier: "That sign-in attempt expired. Please start again.",
  invalid_oauth_code: "The sign-in response was not valid. Please start again.",
  unavailable: "The sign-in service is not available right now.",
  start_failed: "Could not start sign-in. Please try again.",
};

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next } = await searchParams;
  const env = getEnv();
  const mock = env.AUTH_PROVIDER === "dev-mock";
  const live = env.AUTH_PROVIDER === "insforge";
  const dest = safeNextPath(next);
  const errorText = error ? (Object.hasOwn(ERRORS, error) ? ERRORS[error] : "Sign-in could not be completed.") : null;
  return (
    <div className="panel mx-auto max-w-lg p-5 sm:p-9">
      <Brand />
      <h1 className="font-display mt-5 text-3xl font-bold">Sign in</h1>
      <p className="mt-2 text-ink-2">Browsing needs no account. Signing in saves your history across devices and merges what you did as a guest.</p>
      {errorText ? <p role="alert" className="panel mt-4 p-3 text-coral-text">{errorText}</p> : null}
      <div className="mt-6 space-y-3">
        {live ? (
          <>
            <a className="btn btn-secondary w-full" href={`/api/auth/oauth/google?next=${encodeURIComponent(dest)}`}>
              <LogIn size={18} aria-hidden /> Continue with Google
            </a>
            <EmailCodeSignIn next={dest} />
          </>
        ) : (
          <>
            <button className="btn btn-secondary w-full" disabled aria-describedby="blocked">
              <LogIn size={18} aria-hidden /> Continue with Google
            </button>
            <button className="btn btn-secondary w-full" disabled aria-describedby="blocked">
              <Mail size={18} aria-hidden /> Continue with email code
            </button>
          </>
        )}
        <Link href="/" className="btn btn-primary w-full">Continue as guest</Link>
      </div>
      {live ? null : (
        <p id="blocked" className="panel mt-4 p-3 text-sm text-ink-2" data-testid="auth-blocked">
          Google and email-code sign-in are <strong>not available</strong> in this deployment. You can keep browsing as a guest.
        </p>
      )}
      {mock ? <DevMockLogin /> : null}
    </div>
  );
}
