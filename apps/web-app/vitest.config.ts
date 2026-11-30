import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "server-only": path.resolve(import.meta.dirname, "src/test/server-only-stub.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["src/test/setup.ts"],
    // Several files start a PostgreSQL WASM engine in parallel workers and some re-import the whole route graph cold; the 5 s default
    // made those tests fail under load although nothing was wrong (observed in session 4). Logic failures still fail fast.
    testTimeout: 30_000,
    hookTimeout: 180_000,
  },
});
