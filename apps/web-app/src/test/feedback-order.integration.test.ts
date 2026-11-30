import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { Client } from "./harness";
import { GET as sessionGET } from "@/app/api/session/route";
import { PUT as feedbackPUT, DELETE as feedbackDELETE } from "@/app/api/feedback/[id]/route";
import { getRepo } from "@/lib/store/backend";

async function guest() {
  const c = new Client();
  c.csrf = (await c.call(sessionGET, "GET", "/api/session")).json.csrfToken;
  const subject = `g:${c.cookies.get("cm_gid")!.split(".")[0]}`;
  return { c, subject };
}
const put = (c: Client, id: number, ts?: number | string) =>
  c.call(feedbackPUT, "PUT", `/api/feedback/${id}`, { body: { state: "not_interested" }, params: { id: String(id) }, headers: ts === undefined ? {} : { "x-op-ts": String(ts) } });
const del = (c: Client, id: number, ts?: number | string) =>
  c.call(feedbackDELETE, "DELETE", `/api/feedback/${id}`, { params: { id: String(id) }, headers: ts === undefined ? {} : { "x-op-ts": String(ts) } });
const hiddenEvents = async (subject: string, id: number) => (await getRepo().rankEvents(subject)).filter((e) => e.movieId === id && e.weight < 0).length;

describe("hide / undo ordering over HTTP", () => {
  it("a hide that arrives after a newer undo is ignored, and records no event", async () => {
    const { c, subject } = await guest();
    const now = Date.now();
    expect((await del(c, 1, now + 20)).json).toMatchObject({ applied: true });
    const late = await put(c, 1, now + 10);
    expect(late.status).toBe(200);
    expect(late.json.applied).toBe(false);
    expect(await getRepo().getFeedback(subject, 1)).toBeNull();
    expect(await hiddenEvents(subject, 1)).toBe(0); // a stale hide must not lower the film's score either
  });

  it("the normal order still works: hide then undo then hide again", async () => {
    const { c, subject } = await guest();
    const t = Date.now();
    expect((await put(c, 2, t + 1)).json.applied).toBe(true);
    expect(await getRepo().getFeedback(subject, 2)).toBe("not_interested");
    expect((await del(c, 2, t + 2)).json.applied).toBe(true);
    expect(await getRepo().getFeedback(subject, 2)).toBeNull();
    expect((await put(c, 2, t + 3)).json.applied).toBe(true);
    expect(await getRepo().getFeedback(subject, 2)).toBe("not_interested");
    expect(await hiddenEvents(subject, 2)).toBeGreaterThan(0);
  });

  it("requests without a time behave as before", async () => {
    const { c, subject } = await guest();
    expect((await put(c, 3)).json.applied).toBe(true);
    expect((await del(c, 3)).json.applied).toBe(true);
    expect(await getRepo().getFeedback(subject, 3)).toBeNull();
  });

  it("a malformed or far-future time is ignored instead of blocking later changes", async () => {
    const { c, subject } = await guest();
    for (const bad of ["abc", "-5", "1e9", "9".repeat(20), String(Date.now() + 3_600_000)]) {
      expect((await put(c, 4, bad)).json.applied, bad).toBe(true); // treated as "no time"
    }
    // a wildly future time did not get stored, so a normal request is still accepted
    expect((await del(c, 4, Date.now())).json.applied).toBe(true);
    expect(await getRepo().getFeedback(subject, 4)).toBeNull();
  });

  it("one visitor's operation times never affect another visitor's", async () => {
    const a = await guest();
    const b = await guest();
    const t = Date.now();
    await put(a.c, 5, t + 1000);
    expect((await put(b.c, 5, t)).json.applied).toBe(true);
    expect(randomUUID()).toBeTruthy();
  });
});

import { POST as watchlistPOST, DELETE as watchlistDELETE } from "@/app/api/watchlist/route";
import { PUT as ratingPUT } from "@/app/api/ratings/[id]/route";

describe("watchlist and rating ordering over HTTP", () => {
  it("a late add after a newer remove changes nothing and records no event; a late rating does not overwrite a newer one", async () => {
    const { c, subject } = await guest();
    const t = Date.now();
    const add = (ts: number) => c.call(watchlistPOST, "POST", "/api/watchlist", { body: { movieId: 4 }, headers: { "x-op-ts": String(ts) } });
    const rem = (ts: number) => c.call(watchlistDELETE, "DELETE", "/api/watchlist?movieId=4", { headers: { "x-op-ts": String(ts) } });
    expect((await add(t + 1)).json.applied).toBe(true);
    expect((await rem(t + 3)).json.applied).toBe(true);
    const events = async () => (await getRepo().rankEvents(subject)).filter((e) => e.movieId === 4).length;
    const before = await events();
    const late = await add(t + 2);
    expect(late.status).toBe(200);
    expect(late.json.applied).toBe(false);
    expect(await getRepo().inWatchlist(subject, 4)).toBe(false);
    expect(await events()).toBe(before);

    const rate = (value: number, ts: number) => c.call(ratingPUT, "PUT", "/api/ratings/5", { body: { rating: value }, params: { id: "5" }, headers: { "x-op-ts": String(ts) } });
    expect((await rate(5, t + 10)).json.applied).toBe(true);
    expect((await rate(1, t + 9)).json.applied).toBe(false);
    expect(await getRepo().getRating(subject, 5)).toBe(5);
  });
});
