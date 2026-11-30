import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { getEnv } from "@/lib/env";
import { gatewayImage, type GatewayParams } from "./gateway";

/**
 * Server-side artwork cache. The browser only ever requests same-origin /api/artwork/* URLs; this module fetches each image once
 * through the Trakt gateway, stores it on disk and serves it from there (no hotlinking of the Trakt CDN, no per-view upstream traffic).
 * Genuine "no image" answers are remembered for 24 h (negative cache); transient failures are not cached so they retry.
 * Cached files keep working if the cloud backend is unavailable, which is what makes the local demo resilient.
 */
export type ArtworkKind = "poster" | "backdrop";
export type ArtworkResult = { found: true; bytes: Buffer; contentType: string } | { found: false; transient: boolean };

const EXT: Record<string, string> = { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png" };
const TYPE: Record<string, string> = { webp: "image/webp", jpg: "image/jpeg", png: "image/png" };
const MISS_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_PARALLEL = 4;

const inflight = new Map<string, Promise<ArtworkResult>>();
let active = 0;
const waiting: (() => void)[] = [];

async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_PARALLEL) await new Promise<void>((r) => waiting.push(r));
  active += 1;
  try {
    return await fn();
  } finally {
    active -= 1;
    waiting.shift()?.();
  }
}

export function artworkDir(): string {
  return path.resolve(/*turbopackIgnore: true*/ process.cwd(), getEnv().ARTWORK_CACHE_DIR);
}

export async function hasCachedFile(key: string): Promise<boolean> {
  for (const ext of Object.keys(TYPE)) {
    try {
      await fs.access(path.join(artworkDir(), `${key}.${ext}`));
      return true;
    } catch {
      /* try next extension */
    }
  }
  return false;
}

async function readCached(dir: string, key: string): Promise<ArtworkResult | null> {
  for (const ext of Object.keys(TYPE)) {
    try {
      return { found: true, bytes: await fs.readFile(path.join(dir, `${key}.${ext}`)), contentType: TYPE[ext] };
    } catch {
      /* try next extension */
    }
  }
  try {
    const st = await fs.stat(path.join(dir, `${key}.miss`));
    if (Date.now() - st.mtimeMs < MISS_TTL_MS) return { found: false, transient: false };
  } catch {
    /* no negative entry */
  }
  return null;
}

async function fetchAndStore(dir: string, key: string, params: GatewayParams): Promise<ArtworkResult> {
  const res = await withSlot(() => gatewayImage(params));
  if (res.ok) {
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, `${key}.${EXT[res.contentType]}`);
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, res.bytes);
    await fs.rename(tmp, file);
    return { found: true, bytes: res.bytes, contentType: res.contentType };
  }
  if (res.status === 404 || res.code === "no_image" || res.code === "not_found") {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, `${key}.miss`), String(Date.now()));
    return { found: false, transient: false };
  }
  return { found: false, transient: true };
}

/** `key` must be a safe file stem built by the caller (e.g. "m123-poster"). */
export async function getArtwork(key: string, params: GatewayParams): Promise<ArtworkResult> {
  if (!/^[a-z]\d{1,9}-(poster|backdrop)$/.test(key)) return { found: false, transient: false };
  const dir = artworkDir();
  const cached = await readCached(dir, key);
  if (cached) return cached;
  const running = inflight.get(key);
  if (running) return running;
  const p = fetchAndStore(dir, key, params).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}
