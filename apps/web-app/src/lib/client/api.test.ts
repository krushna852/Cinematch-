import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiWrite } from "./api";

type Call = { phase: "start" | "end"; method: string; path: string; keepalive?: boolean; opTs?: string };

describe("apiWrite server-side ordering", () => {
  let calls: Call[];
  let delays: Record<string, number>;

  beforeEach(() => {
    calls = [];
    delays = {};
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, init?: { method?: string; keepalive?: boolean; headers?: Record<string, string> }) => {
        if (input === "/api/session") return new Response(JSON.stringify({ csrfToken: "t", kind: "guest", roles: [], mode: "x", auth: "x" }), { status: 200 });
        const method = init?.method ?? "GET";
        calls.push({ phase: "start", method, path: input, keepalive: init?.keepalive, opTs: init?.headers?.["x-op-ts"] });
        await new Promise((r) => setTimeout(r, delays[`${method} ${input}`] ?? 5));
        calls.push({ phase: "end", method, path: input });
        return new Response(null, { status: 204 });
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const order = () => calls.map((c) => `${c.phase}:${c.method}:${c.path}`);

  it("sends the opposite writes for one movie at once, in parallel, with strictly increasing operation times", async () => {
    for (const [first, second] of [
      [["/api/ratings/7", "PUT", { rating: 4 }], ["/api/ratings/7", "DELETE"]],
      [["/api/watchlist", "POST", { movieId: 3 }], ["/api/watchlist?movieId=3", "DELETE"]],
      [["/api/watched", "POST", { movieId: 3 }], ["/api/watched?movieId=3", "DELETE"]],
    ] as const) {
      calls.length = 0;
      delays[`${first[1]} ${first[0]}`] = 80;
      const a = apiWrite(first[0], first[1], first[2]);
      const b = apiWrite(second[0], second[1]);
      await new Promise((r) => setTimeout(r, 20));
      // both are on the wire although the first has not finished
      expect(calls.filter((c) => c.phase === "start")).toHaveLength(2);
      expect(calls.some((c) => c.phase === "end" && c.method === first[1] && c.path === first[0])).toBe(false);
      await Promise.all([a, b]);
      const [x, y] = calls.filter((c) => c.phase === "start");
      expect(Number(y.opTs)).toBeGreaterThan(Number(x.opTs));
      expect(x.keepalive).toBe(true);
    }
  });

  it("a failed request does not affect the next one", async () => {
    let n = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string) => {
        if (input === "/api/session") return new Response(JSON.stringify({ csrfToken: "t" }), { status: 200 });
        n += 1;
        return n === 1 ? new Response(JSON.stringify({ error: { code: "boom", message: "no" } }), { status: 500 }) : new Response(null, { status: 204 });
      }),
    );
    const first = apiWrite("/api/ratings/9", "PUT", { rating: 4 });
    const second = apiWrite("/api/ratings/9", "DELETE");
    await expect(first).rejects.toThrow();
    await expect(second).resolves.toBeUndefined();
  });

  it("event logging and admin writes carry no operation time; ordered writes use keepalive", async () => {
    await apiWrite("/api/watchlist", "POST", { movieId: 4 });
    await apiWrite("/api/admin/settings", "PUT", { key: "announcement", value: "x" });
    await apiWrite("/api/events", "POST", { movieId: 4 }, { keepalive: true });
    const starts = calls.filter((c) => c.phase === "start");
    expect(starts.map((c) => [c.path, c.keepalive, c.opTs === undefined])).toEqual([
      ["/api/watchlist", true, false],
      ["/api/admin/settings", undefined, true],
      ["/api/events", true, true],
    ]);
  });

  it("a fresh session replaces the cached CSRF token straight away", async () => {
    const { getSession } = await import("./api");
    expect((await getSession()).csrfToken).toBe("t");
    const sessions = vi.fn(async () => new Response(JSON.stringify({ csrfToken: "new-token" }), { status: 200 }));
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: { headers?: Record<string, string> }) => {
      if (input === "/api/session") return sessions();
      expect(init?.headers?.["x-csrf-token"]).toBe("new-token");
      return new Response(null, { status: 204 });
    }));
    await getSession(true);
    await expect(apiWrite("/api/ratings/3", "DELETE")).resolves.toBeUndefined();
  });

  it("feedback is ordered by the server: an immediate undo leaves at once, in parallel, with a newer operation time", async () => {
    delays["PUT /api/feedback/7"] = 80;
    const hide = apiWrite("/api/feedback/7", "PUT", { state: "not_interested" });
    const undo = apiWrite("/api/feedback/7", "DELETE");
    await new Promise((r) => setTimeout(r, 20));
    // both requests are on the wire although the hide has not finished
    expect(order().filter((o) => o.startsWith("start"))).toEqual(["start:PUT:/api/feedback/7", "start:DELETE:/api/feedback/7"]);
    expect(order()).not.toContain("end:PUT:/api/feedback/7");
    await Promise.all([hide, undo]);
    const [put, del] = calls.filter((c) => c.phase === "start");
    expect(Number(del.opTs)).toBeGreaterThan(Number(put.opTs));
    expect(put.keepalive).toBe(true);
  });

  it("operation times strictly increase even inside one millisecond", async () => {
    await Promise.all(Array.from({ length: 6 }, (_, i) => apiWrite(`/api/feedback/${20 + i}`, i % 2 ? "DELETE" : "PUT", i % 2 ? undefined : { state: "like" })));
    const ts = calls.filter((c) => c.phase === "start").map((c) => Number(c.opTs));
    expect(new Set(ts).size).toBe(ts.length);
    expect([...ts].sort((a, b) => a - b)).toEqual(ts);
  });

  it("only the ordered kinds carry an operation time", async () => {
    await apiWrite("/api/events", "POST", { movieId: 3 });
    await apiWrite("/api/me", "DELETE");
    expect(calls.filter((c) => c.phase === "start").every((c) => c.opTs === undefined)).toBe(true);
  });
});
