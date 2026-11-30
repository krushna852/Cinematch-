import "server-only";
import { getEnv } from "@/lib/env";
import { createRestAuth } from "@/lib/insforge/rest";
import { createInsforgeAuth, type InsforgeAuth } from "./insforge-auth";

/** What the sign-in routes need from an identity provider. Signing out is local: the app never keeps the provider's tokens. */
export type AuthProvider = Omit<InsforgeAuth, "signOut">;

/** The provider is not connected in this environment. Always surfaced as a 503; never answered with a fake session. */
export class AuthUnavailableError extends Error {
  constructor(message = "Sign-in is not connected in this environment.") {
    super(message);
    this.name = "AuthUnavailableError";
  }
}

let testProvider: AuthProvider | undefined;
/**
 * Test-only injection point for route tests. It is a function call, not an environment switch, so no configuration can turn it on in a
 * running deployment, and it refuses to work when NODE_ENV or APP_ENV says production.
 */
export function setAuthProviderForTests(provider: AuthProvider | undefined) {
  if (provider && (process.env.NODE_ENV === "production" || process.env.APP_ENV === "production")) {
    throw new Error("A test authentication provider is forbidden in production.");
  }
  testProvider = provider;
}

/** A new, stateless REST auth client per call: no tokens are held in a shared object, so none can leak between visitors. */
export async function getAuthProvider(): Promise<AuthProvider> {
  if (testProvider) return testProvider;
  const env = getEnv();
  if (env.AUTH_PROVIDER !== "insforge") throw new AuthUnavailableError();
  if (!env.INSFORGE_BASE_URL || !env.INSFORGE_ANON_KEY) throw new AuthUnavailableError();
  return createInsforgeAuth(createRestAuth({ baseUrl: env.INSFORGE_BASE_URL, key: env.INSFORGE_ANON_KEY, timeoutMs: 10_000 }), env.APP_ORIGIN);
}
