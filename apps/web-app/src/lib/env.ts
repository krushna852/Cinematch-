import "server-only";
import { z } from "zod";

/**
 * Server-side environment validation. Nothing here is ever exposed to the browser.
 * The app runs locally with NO production InsForge credentials: `DATA_MODE=dev-fixture` uses the
 * MovieLens-derived dev catalogue and a local SQLite store, and the UI labels it as such.
 */
const schema = z.object({
  APP_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_ORIGIN: z.url().default("http://localhost:3000"),
  DATA_MODE: z.enum(["dev-fixture", "insforge"]).default("dev-fixture"),
  DEV_CATALOG_DIR: z.string().default("../../data/processed/dev-catalog"),
  DEV_STORE_PATH: z.string().default(".data/dev.sqlite"),
  GUEST_COOKIE_SECRET: z.string().min(16),
  CSRF_SECRET: z.string().min(16),
  // Explicitly-labelled local test authentication. Refused when APP_ENV=production.
  AUTH_PROVIDER: z.enum(["none", "dev-mock", "insforge"]).default("none"),
  INSFORGE_BASE_URL: z.url().optional(),
  INSFORGE_ANON_KEY: z.string().optional(),
  INSFORGE_SERVER_KEY: z.string().optional(),
  TMDB_READ_ACCESS_TOKEN: z.string().optional(),
  // Trakt gateway = the InsForge edge function backend/edge-functions/trakt-movies.ts. Server-side only; optional (artwork falls back to illustrations).
  TRAKT_GATEWAY_URL: z.url().optional(),
  TRAKT_GATEWAY_TOKEN: z.string().min(16).optional(),
  ARTWORK_CACHE_DIR: z.string().default(".data/artwork"),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const raw = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v !== "" && !v.startsWith("<"))) as Record<string, string>;
  // Fail closed on a production Node runtime when APP_ENV is omitted. Playwright's
  // local next-start harness sets APP_ENV=development explicitly on localhost.
  if (!raw.APP_ENV && source.NODE_ENV === "production") raw.APP_ENV = "production";
  const env = schema.parse(raw);
  if (env.APP_ENV === "production" && env.AUTH_PROVIDER === "dev-mock") {
    throw new Error("AUTH_PROVIDER=dev-mock is forbidden when APP_ENV=production");
  }
  if (env.APP_ENV === "production" && env.DATA_MODE === "dev-fixture") {
    throw new Error("DATA_MODE=dev-fixture is forbidden when APP_ENV=production");
  }
  if (env.AUTH_PROVIDER === "insforge" && !(env.INSFORGE_BASE_URL && env.INSFORGE_ANON_KEY)) {
    throw new Error("AUTH_PROVIDER=insforge requires INSFORGE_BASE_URL and INSFORGE_ANON_KEY");
  }
  if (env.DATA_MODE === "insforge" && !(env.INSFORGE_BASE_URL && env.INSFORGE_SERVER_KEY)) {
    throw new Error("DATA_MODE=insforge requires INSFORGE_BASE_URL and INSFORGE_SERVER_KEY");
  }
  if (env.APP_ENV === "production" && new URL(env.APP_ORIGIN).protocol !== "https:") {
    throw new Error("APP_ORIGIN must be https in production");
  }
  if (source.NODE_ENV === "production" && env.APP_ENV !== "production") {
    const host = new URL(env.APP_ORIGIN).hostname;
    if (host !== "localhost" && host !== "127.0.0.1" && host !== "[::1]") {
      throw new Error("Non-production APP_ENV is forbidden on public origins in a production Node runtime");
    }
  }
  return env;
}

export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}

export function isDevFixtureMode(): boolean {
  return getEnv().DATA_MODE === "dev-fixture";
}
