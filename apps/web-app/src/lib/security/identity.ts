import "server-only";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { getRepo } from "@/lib/store/backend";
import { hmac, randomToken, safeEqual, sha256Hex, sign, UUID_RE, unsign } from "./crypto";
import { now } from "@/lib/store/local-store";

export const GUEST_COOKIE = "cm_gid";
export const SESSION_COOKIE = "cm_sid";
const GUEST_MAX_AGE = 400 * 24 * 3600; // browser cap
const SESSION_MAX_AGE = 30 * 24 * 3600;

export type Role = "super_admin" | "content_admin" | "ml_admin" | "analyst" | "moderator";

export interface Identity {
  kind: "user" | "guest" | "anonymous";
  /** "u:<id>" | "g:<uuid>" | null */
  subject: string | null;
  userId: string | null;
  guestId: string | null;
  roles: Role[];
}

const secure = () => getEnv().APP_ENV === "production";

export function readGuestId(value: string | undefined): string | null {
  const id = unsign(getEnv().GUEST_COOKIE_SECRET, value);
  return id && UUID_RE.test(id) ? id : null;
}

async function readSession(sidValue: string | undefined): Promise<{ userId: string } | null> {
  if (!sidValue || getEnv().AUTH_PROVIDER === "none") return null;
  const row = await getRepo().sessionGet(sha256Hex(sidValue));
  if (!row || row.revokedAt || row.expiresAt < now()) return null;
  return { userId: row.userId };
}

export async function identityFromCookies(get: (name: string) => string | undefined): Promise<Identity> {
  const sess = await readSession(get(SESSION_COOKIE));
  const guestId = readGuestId(get(GUEST_COOKIE));
  if (sess) {
    return { kind: "user", subject: `u:${sess.userId}`, userId: sess.userId, guestId, roles: (await getRepo().adminRoles(sess.userId)) as Role[] };
  }
  if (guestId) return { kind: "guest", subject: `g:${guestId}`, userId: null, guestId, roles: [] };
  return { kind: "anonymous", subject: null, userId: null, guestId: null, roles: [] };
}

/** For Server Components / layouts (read-only; cannot set cookies). */
export async function getIdentity(): Promise<Identity> {
  const jar = await cookies();
  return identityFromCookies((n) => jar.get(n)?.value);
}

export async function identityFromRequest(req: NextRequest): Promise<Identity> {
  return identityFromCookies((n) => req.cookies.get(n)?.value);
}

/** Issues a guest cookie when none (or a tampered one) is present. */
export async function ensureGuest(req: NextRequest, res: NextResponse | null): Promise<{ identity: Identity; issued: boolean; setOn: (r: NextResponse) => void }> {
  const identity = await identityFromRequest(req);
  if (identity.kind !== "anonymous") return { identity, issued: false, setOn: () => {} };
  const id = randomUUID();
  const apply = (r: NextResponse) =>
    r.cookies.set(GUEST_COOKIE, sign(getEnv().GUEST_COOKIE_SECRET, id), {
      httpOnly: true,
      secure: secure(),
      sameSite: "lax",
      path: "/",
      maxAge: GUEST_MAX_AGE,
    });
  if (res) apply(res);
  return { identity: { kind: "guest", subject: `g:${id}`, userId: null, guestId: id, roles: [] }, issued: true, setOn: apply };
}

/** Stateless synchroniser token bound to the subject. */
export function csrfTokenFor(subject: string): string {
  return hmac(getEnv().CSRF_SECRET, `csrf:${subject}`);
}

export function verifyCsrf(subject: string, token: string | null): boolean {
  return !!token && safeEqual(token, csrfTokenFor(subject));
}

// ---------- local test authentication (AUTH_PROVIDER=dev-mock only; never in production) ----------

export const SESSION_TTL_SECONDS = SESSION_MAX_AGE;

/** The only place a session cookie is written. httpOnly, SameSite=Lax, Secure in production. The value is a random id; only its SHA-256 is stored. */
export function setSessionCookie(res: NextResponse, sid: string) {
  res.cookies.set(SESSION_COOKIE, sid, { httpOnly: true, secure: secure(), sameSite: "lax", path: "/", maxAge: SESSION_MAX_AGE });
}

export async function createMockSession(userId: string, res: NextResponse) {
  if (getEnv().AUTH_PROVIDER !== "dev-mock" || getEnv().APP_ENV === "production") throw new Error("dev-mock auth is disabled");
  const sid = randomToken();
  await getRepo().sessionCreate(sha256Hex(sid), userId, SESSION_MAX_AGE);
  setSessionCookie(res, sid);
}

export async function revokeSession(req: NextRequest, res: NextResponse, all = false) {
  const sid = req.cookies.get(SESSION_COOKIE)?.value;
  if (sid) await getRepo().sessionRevoke(sha256Hex(sid), all);
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, secure: secure(), sameSite: "lax", path: "/", maxAge: 0 });
  // After logout a NEW guest id is issued so the next person on a shared device inherits nothing.
  res.cookies.set(GUEST_COOKIE, sign(getEnv().GUEST_COOKIE_SECRET, randomUUID()), {
    httpOnly: true,
    secure: secure(),
    sameSite: "lax",
    path: "/",
    maxAge: GUEST_MAX_AGE,
  });
}

/** Role permissions matrix (server-side authority; UI hiding is cosmetic). */
export const ADMIN_PERMISSIONS = {
  "admin.overview": ["super_admin", "content_admin", "ml_admin", "analyst", "moderator"],
  "admin.catalog": ["super_admin", "content_admin"],
  "admin.media": ["super_admin", "content_admin"],
  "admin.analytics": ["super_admin", "analyst"],
  "admin.users": ["super_admin", "moderator"],
  "admin.ml": ["super_admin", "ml_admin", "analyst"],
  "admin.ops": ["super_admin", "ml_admin", "content_admin"],
  "admin.audit": ["super_admin", "analyst"],
  "admin.privacy": ["super_admin"],
  "admin.roles": ["super_admin"],
  "admin.settings": ["super_admin"],
} as const satisfies Record<string, readonly Role[]>;
export type Permission = keyof typeof ADMIN_PERMISSIONS;

export function can(identity: Identity, permission: Permission): boolean {
  return identity.kind === "user" && identity.roles.some((r) => (ADMIN_PERMISSIONS[permission] as readonly string[]).includes(r));
}
