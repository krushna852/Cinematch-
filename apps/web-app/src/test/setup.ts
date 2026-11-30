import "@testing-library/jest-dom/vitest";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

// Deterministic, isolated environment for tests: synthetic fixture catalogue + temp SQLite file.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cinematch-test-"));
process.env.APP_ENV ??= "test";
process.env.APP_ORIGIN ??= "http://localhost:3000";
process.env.DATA_MODE ??= "dev-fixture";
process.env.AUTH_PROVIDER ??= "dev-mock";
process.env.GUEST_COOKIE_SECRET ??= "test-guest-secret-0123456789abcdef";
process.env.CSRF_SECRET ??= "test-csrf-secret-0123456789abcdef";
process.env.DEV_CATALOG_DIR ??= path.resolve(import.meta.dirname, "../../../../tests/fixtures/dev-catalog-mini");
process.env.DEV_STORE_PATH ??= path.join(tmp, "test.sqlite");
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => cleanup());
