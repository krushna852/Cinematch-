import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const b64url = (b: Buffer) => b.toString("base64url");

export function hmac(secret: string, message: string): string {
  return b64url(createHmac("sha256", secret).update(message).digest());
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/** `value.signature`; a tampered value fails verification and must be replaced by the caller. */
export function sign(secret: string, value: string): string {
  return `${value}.${hmac(secret, value)}`;
}

export function unsign(secret: string, signed: string | undefined): string | null {
  if (!signed) return null;
  const i = signed.lastIndexOf(".");
  if (i < 1) return null;
  const value = signed.slice(0, i);
  return safeEqual(signed.slice(i + 1), hmac(secret, value)) ? value : null;
}

export const sha256Hex = (s: string) => createHash("sha256").update(s).digest("hex");
export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Redacts values that must never appear in logs. */
export function redact(input: unknown): unknown {
  if (typeof input === "string") return input.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]").replace(/Bearer\s+\S+/gi, "Bearer [redacted]");
  if (Array.isArray(input)) return input.map(redact);
  if (input && typeof input === "object") {
    return Object.fromEntries(
      Object.entries(input as Record<string, unknown>).map(([k, v]) => [
        k,
        /token|secret|password|cookie|authorization|key/i.test(k) ? "[redacted]" : redact(v),
      ]),
    );
  }
  return input;
}

/** Only same-origin relative paths are allowed as redirect targets (prevents open redirects). */
export function safeNextPath(next: string | null | undefined, fallback = "/"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\") || /[\u0000-\u001f]/.test(next)) return fallback;
  try {
    const u = new URL(next, "http://localhost");
    return u.origin === "http://localhost" ? u.pathname + u.search : fallback;
  } catch {
    return fallback;
  }
}
