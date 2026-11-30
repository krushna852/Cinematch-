import type { FreeImage } from "./types";

/** Subset of the MediaWiki `imageinfo` result we rely on. Pure and network-free so the
 * license gate can be tested exhaustively. A file is accepted only when EVERY check passes. */
export interface CommonsImageInfo {
  thumburl?: string; url?: string; descriptionurl?: string;
  thumbwidth?: number; thumbheight?: number; width?: number; height?: number;
  extmetadata?: Record<string, { value?: string } | undefined>;
}
const HOSTS = new Set(["upload.wikimedia.org", "commons.wikimedia.org"]);
/** CC0, CC BY, CC BY-SA (any 1.0-4.0 version) and public domain only. Noncommercial (NC),
 * no-derivatives (ND), GFDL-only, fair-use and unknown licenses are all rejected. */
const APPROVED = /^(?:CC0(?: 1\.0)?|CC BY(?:-SA)? [1-4]\.\d|CC BY(?:-SA)? [1-4]|Public domain|PD-old(?:-[\w-]+)?)$/i;

export function trustCommonsImageUrl(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && u.username === "" && u.password === "" && HOSTS.has(u.hostname);
  } catch { return false; }
}
export function plain(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim().slice(0, 170);
}
export function permittedLicense(name: string, url: string): boolean {
  if (!APPROVED.test(name.trim())) return false;
  try {
    const l = new URL(url);
    return l.protocol === "https:" && (l.hostname === "creativecommons.org" || l.hostname === "commons.wikimedia.org");
  } catch { return false; }
}
/**
 * Accepts a Commons file only if: license short name is approved AND has a valid https license
 * URL on creativecommons.org/commons; image and description URLs are on Wikimedia hosts; the
 * file is not flagged NonFree (fair use); it carries no Restrictions (trademark, personality,
 * insignia, ... : possible underlying rights); and it is at least 80x80. Returns undefined
 * otherwise so the caller falls back to original CineMatch artwork.
 */
export function freeImageFromInfo(info: CommonsImageInfo | undefined): FreeImage | undefined {
  if (!info) return undefined;
  const meta = info.extmetadata ?? {};
  const license = plain(meta.LicenseShortName?.value);
  const licenseUrl = meta.LicenseUrl?.value ?? "";
  const imageUrl = info.thumburl ?? info.url;
  const descriptionUrl = info.descriptionurl;
  if (!permittedLicense(license, licenseUrl)) return undefined;
  if (!trustCommonsImageUrl(imageUrl) || !trustCommonsImageUrl(descriptionUrl)) return undefined;
  if (/^(true|1|yes)$/i.test(plain(meta.NonFree?.value))) return undefined;
  if (plain(meta.Restrictions?.value) !== "") return undefined;
  const width = info.thumbwidth ?? info.width ?? 0;
  const height = info.thumbheight ?? info.height ?? 0;
  if (width < 80 || height < 80) return undefined;
  return { url: imageUrl, descriptionUrl, license, licenseUrl, author: plain(meta.Artist?.value) || null, width, height };
}
