import "server-only";
import { getEnv } from "@/lib/env";
import { createRestRpcClient } from "@/lib/insforge/rest";
import { createAdminRepo } from "./admin-repo";
import { createInsforgeRepo, type RpcClient } from "./insforge-repo";
import { BackendError, promisify, type DataPort, type Promisified } from "./ports";
import { createRepo, type Repo } from "./repo";
import type { AdminRepo } from "./admin-repo";

/**
 * Chooses the data backend from DATA_MODE, once per process.
 *  - dev-fixture: local SQLite (development and tests; refused when APP_ENV=production by lib/env).
 *  - insforge:    the InsForge adapter. It NEVER falls back to SQLite: missing credentials or an unreachable service
 *                 surfaces as BackendError("backend_unavailable"), which the API layer turns into a 503.
 */
export type BackendKind = "local" | "insforge";
interface Backend {
  kind: BackendKind;
  port: DataPort;
}
const g = globalThis as unknown as { __cmBackend?: Backend };

/** REST client built from the environment on first use; a missing configuration surfaces as BackendError (never a fallback). */
function lazyInsforgeClient(): RpcClient {
  let client: RpcClient | undefined;
  const load = () => {
    if (client) return client;
    const env = getEnv();
    if (!env.INSFORGE_BASE_URL || !env.INSFORGE_SERVER_KEY) throw new BackendError("backend_unavailable", "The data backend is not configured.");
    // Server-only key, read from the environment and sent only in the Authorization header. No retries (non-idempotent RPCs).
    return (client = createRestRpcClient({ baseUrl: env.INSFORGE_BASE_URL, key: env.INSFORGE_SERVER_KEY, timeoutMs: 8000 }));
  };
  return { database: { rpc: async (fn, args) => load().database.rpc(fn, args) } };
}

function create(): Backend {
  if (getEnv().DATA_MODE === "insforge") return { kind: "insforge", port: createInsforgeRepo(lazyInsforgeClient()) };
  return { kind: "local", port: promisify({ ...createRepo(), ...createAdminRepo() }) as unknown as DataPort };
}

export function getBackend(): Backend {
  return (g.__cmBackend ??= create());
}
export const getRepo = (): Promisified<Repo> => getBackend().port;
export const getAdminRepo = (): Promisified<AdminRepo> => getBackend().port;

/** Test hook: replace the process-wide backend (pass undefined to re-select from the environment). */
export function setBackendForTests(backend: Backend | undefined) {
  g.__cmBackend = backend;
}
