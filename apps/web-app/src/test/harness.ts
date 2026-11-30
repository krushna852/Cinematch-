import { NextRequest } from "next/server";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RouteFn = (req: NextRequest, ctx: { params: Promise<any> }) => Promise<Response>;

/** Minimal cookie-jar HTTP client that invokes Next route handlers in-process. */
export class Client {
  cookies = new Map<string, string>();
  csrf = "";
  constructor(readonly origin = "http://localhost:3000") {}

  private header(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  async call(handler: RouteFn, method: string, url: string, opts: { body?: unknown; params?: Record<string, string>; origin?: string | null; csrf?: string | null; headers?: Record<string, string> } = {}) {
    const headers = new Headers(opts.headers);
    if (this.cookies.size) headers.set("cookie", this.header());
    if (method !== "GET") {
      if (opts.origin !== null) headers.set("origin", opts.origin ?? this.origin);
      const token = opts.csrf === undefined ? this.csrf : opts.csrf;
      if (token) headers.set("x-csrf-token", token);
      headers.set("content-type", "application/json");
    }
    const req = new NextRequest(new URL(url, this.origin), { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
    const res = await handler(req, { params: Promise.resolve(opts.params ?? {}) });
    for (const sc of res.headers.getSetCookie()) {
      const [pair] = sc.split(";");
      const i = pair.indexOf("=");
      const name = pair.slice(0, i);
      const value = pair.slice(i + 1);
      if (/max-age=0/i.test(sc) || value === "") this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    const text = await res.text();
    let json: any = null; // eslint-disable-line @typescript-eslint/no-explicit-any
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* non-JSON */
    }
    return { status: res.status, json, headers: res.headers };
  }
}
