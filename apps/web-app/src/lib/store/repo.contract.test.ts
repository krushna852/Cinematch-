import { defineRepoContract } from "@/test/repo-contract";
import { createAdminRepo } from "./admin-repo";
import { openDb } from "./local-store";
import { promisify, type DataPort } from "./ports";
import { createRepo } from "./repo";

const fresh = () => {
  const db = openDb(":memory:");
  return promisify({ ...createRepo(db), ...createAdminRepo(db) }) as unknown as DataPort;
};

// The synchronous SQLite repositories are the reference semantics. Contract cases are shared with the InsForge adapter.
defineRepoContract("local SQLite (reference implementation, promisified)", async () => {
  let port = fresh();
  return {
    get port() {
      return port;
    },
    async reset() {
      port = fresh();
    },
    async close() {},
  };
});
