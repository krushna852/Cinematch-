import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isArtworkUrl, posterChain } from "@/lib/media/tmdb-images";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cm-art-"));
const env = { TRAKT_GATEWAY_URL: "https://gateway.test/functions/trakt-movies", TRAKT_GATEWAY_TOKEN: "t".repeat(32), ARTWORK_CACHE_DIR: dir, GUEST_COOKIE_SECRET: "g".repeat(32), CSRF_SECRET: "c".repeat(32) };

async function load() {
  vi.resetModules();
  Object.assign(process.env, env);
  const gateway = await import("./gateway");
  const artwork = await import("./artwork");
  const service = await import("./service");
  return { gateway, artwork, service };
}

const image = (status = 200, type = "image/webp") => new Response(status === 200 ? new Uint8Array([1, 2, 3]) : JSON.stringify({ error: status === 404 ? "no_image" : "upstream_error" }), { status, headers: { "content-type": status === 200 ? type : "application/json" } });

beforeEach(() => {
  for (const f of fs.readdirSync(dir)) fs.rmSync(path.join(dir, f), { force: true });
});
afterEach(() => vi.unstubAllGlobals());

describe("artwork URLs in the poster chain", () => {
  const base = { title: "T", posterPath: null, altPosterPath: null, backdropPath: null };
  it("puts same-origin artwork first and rejects arbitrary URLs", () => {
    expect(posterChain({ ...base, artwork: { poster: "/api/artwork/12/poster" } }, 300).map((c) => c.kind)).toEqual(["artwork"]);
    expect(posterChain({ ...base, artwork: { poster: "/api/artwork/trakt/12/poster" } }, 300)).toHaveLength(1);
    expect(isArtworkUrl("https://evil.example/x.jpg")).toBe(false);
    expect(isArtworkUrl("//evil.example/api/artwork/1/poster")).toBe(false);
    expect(posterChain({ ...base, artwork: { poster: "https://evil.example/x.jpg" } }, 300)).toEqual([]);
  });
});

describe("artwork cache", () => {
  it("fetches once, then serves from disk without calling the gateway", async () => {
    const { artwork } = await load();
    const fetchMock = vi.fn(async () => image());
    vi.stubGlobal("fetch", fetchMock);
    const a = await artwork.getArtwork("m1-poster", { action: "image", imdb: "tt0114709" });
    const b = await artwork.getArtwork("m1-poster", { action: "image", imdb: "tt0114709" });
    expect(a.found && b.found).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fs.existsSync(path.join(dir, "m1-poster.webp"))).toBe(true);
  });
  it("remembers a genuine 'no image' but does not cache transient failures", async () => {
    const { artwork, gateway } = await load();
    vi.stubGlobal("fetch", vi.fn(async () => image(404)));
    expect(await artwork.getArtwork("m2-poster", { action: "image" })).toEqual({ found: false, transient: false });
    const f = vi.fn(async () => image());
    vi.stubGlobal("fetch", f);
    expect(await artwork.getArtwork("m2-poster", { action: "image" })).toEqual({ found: false, transient: false });
    expect(f).not.toHaveBeenCalled();
    gateway.resetBreakerForTests();
    vi.stubGlobal("fetch", vi.fn(async () => image(502)));
    expect(await artwork.getArtwork("m3-poster", { action: "image" })).toEqual({ found: false, transient: true });
    expect(fs.existsSync(path.join(dir, "m3-poster.miss"))).toBe(false);
  });
  it("rejects unsafe cache keys", async () => {
    const { artwork } = await load();
    expect(await artwork.getArtwork("../../etc-poster", {})).toEqual({ found: false, transient: false });
  });
});

describe("gateway", () => {
  it("sends the token header and never puts it in the URL", async () => {
    const { gateway } = await load();
    const f = vi.fn(async (_u: URL | string, init?: RequestInit) => new Response(JSON.stringify({ items: [] }), { headers: { "content-type": "application/json" }, status: 200, ...(init ? {} : {}) }));
    vi.stubGlobal("fetch", f);
    await gateway.gatewayJson({ action: "trending", limit: 5 });
    const [url, init] = f.mock.calls[0];
    expect(String(url)).toContain("action=trending");
    expect(String(url)).not.toContain(env.TRAKT_GATEWAY_TOKEN);
    expect((init!.headers as Record<string, string>)["x-cinematch-token"]).toBe(env.TRAKT_GATEWAY_TOKEN);
  });
  it("opens the circuit after repeated failures so pages fall back instantly", async () => {
    const { gateway } = await load();
    const f = vi.fn(async () => image(502));
    vi.stubGlobal("fetch", f);
    for (let i = 0; i < 3; i++) await gateway.gatewayImage({ action: "image" });
    const r = await gateway.gatewayImage({ action: "image" });
    expect(r).toMatchObject({ ok: false, code: "circuit_open" });
    expect(f).toHaveBeenCalledTimes(3);
  });
  it("reports network errors and invalid image types as failures", async () => {
    const { gateway } = await load();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    expect(await gateway.gatewayJson({ action: "health" })).toMatchObject({ ok: false, code: "unreachable" });
    gateway.resetBreakerForTests();
    vi.stubGlobal("fetch", vi.fn(async () => image(200, "text/html")));
    expect(await gateway.gatewayImage({ action: "image" })).toMatchObject({ ok: false, code: "invalid_response" });
  });
  it("is disabled without configuration", async () => {
    vi.resetModules();
    delete process.env.TRAKT_GATEWAY_URL;
    delete process.env.TRAKT_GATEWAY_TOKEN;
    const gateway = await import("./gateway");
    expect(gateway.traktConfigured()).toBe(false);
    expect(await gateway.gatewayJson({ action: "health" })).toMatchObject({ ok: false, code: "not_configured" });
  });
  it("builds verified lookup params from MovieLens ids", async () => {
    const { service } = await load();
    expect(service.imdbCode(114709)).toBe("tt0114709");
    expect(service.imdbCode(null)).toBeUndefined();
    expect(service.lookupParams({ imdbId: 133093, tmdbId: 603, title: "Matrix, The", year: 1999 })).toEqual({ imdb: "tt0133093", tmdb: 603, title: "Matrix, The", year: 1999 });
  });
});
