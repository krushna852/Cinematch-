import { describe, expect, it } from "vitest";
import { freeImageFromInfo, permittedLicense, plain, trustCommonsImageUrl, type CommonsImageInfo } from "./commons";

const CC = "https://creativecommons.org/licenses/by-sa/4.0";
function info(over: Partial<CommonsImageInfo> = {}, meta: Record<string, string> = {}): CommonsImageInfo {
  const ext: Record<string, { value: string }> = {
    LicenseShortName: { value: "CC BY-SA 4.0" }, LicenseUrl: { value: CC },
    Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:X">Jane <b>Doe</b></a>' },
  };
  for (const [k, v] of Object.entries(meta)) ext[k] = { value: v };
  return {
    thumburl: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/F.jpg/900px-F.jpg",
    descriptionurl: "https://commons.wikimedia.org/wiki/File:F.jpg",
    thumbwidth: 900, thumbheight: 600, extmetadata: ext, ...over,
  };
}

describe("Commons license gate", () => {
  it("accepts a verified CC BY-SA file and returns attribution data with markup stripped", () => {
    const img = freeImageFromInfo(info());
    expect(img).toMatchObject({ license: "CC BY-SA 4.0", licenseUrl: CC, author: "Jane Doe", width: 900, height: 600 });
    expect(img?.descriptionUrl).toBe("https://commons.wikimedia.org/wiki/File:F.jpg");
  });
  it.each(["CC0", "CC0 1.0", "CC BY 2.0", "CC BY-SA 3.0", "Public domain", "PD-old-70"])("accepts %s", (name) => {
    expect(permittedLicense(name, CC)).toBe(true);
  });
  it.each(["CC BY-NC 4.0", "CC BY-NC-SA 3.0", "CC BY-ND 4.0", "CC BY-NC-ND 2.0", "GFDL", "Fair use", "Copyrighted free use", "All rights reserved", "", "CC BY 5.0", "Public domain in the US only maybe"])("rejects %s", (name) => {
    expect(permittedLicense(name, CC)).toBe(false);
  });
  it("requires a valid https license URL on an approved host", () => {
    expect(permittedLicense("CC0", "")).toBe(false);
    expect(permittedLicense("CC0", "http://creativecommons.org/publicdomain/zero/1.0/")).toBe(false);
    expect(permittedLicense("CC0", "https://evil.example/licenses/by/4.0")).toBe(false);
    expect(permittedLicense("CC0", "javascript:alert(1)")).toBe(false);
    expect(permittedLicense("CC0", "https://creativecommons.org.evil.example/x")).toBe(false);
  });
  it("rejects fair-use / non-free flagged files even with a free-looking license", () => {
    expect(freeImageFromInfo(info({}, { NonFree: "true" }))).toBeUndefined();
    expect(freeImageFromInfo(info({}, { NonFree: "1" }))).toBeUndefined();
  });
  it("rejects files carrying any Commons restriction (trademark, personality, insignia...)", () => {
    expect(freeImageFromInfo(info({}, { Restrictions: "trademarked" }))).toBeUndefined();
    expect(freeImageFromInfo(info({}, { Restrictions: "personality" }))).toBeUndefined();
    expect(freeImageFromInfo(info({}, { Restrictions: "" }))).toBeDefined();
  });
  it("rejects hosts outside Wikimedia, plain http, userinfo tricks and look-alike hosts", () => {
    for (const bad of [
      "https://evil.example/p.jpg", "http://upload.wikimedia.org/p.jpg",
      "https://upload.wikimedia.org.evil.example/p.jpg", "https://upload.wikimedia.org@evil.example/p.jpg",
      "https://user:pw@upload.wikimedia.org/p.jpg", "data:image/png;base64,AAAA", "//upload.wikimedia.org/p.jpg", "",
    ]) expect(trustCommonsImageUrl(bad)).toBe(false);
    expect(freeImageFromInfo(info({ thumburl: "https://evil.example/p.jpg" }))).toBeUndefined();
    expect(freeImageFromInfo(info({ descriptionurl: "https://evil.example/File:F.jpg" }))).toBeUndefined();
    expect(freeImageFromInfo(info({ thumburl: undefined, url: "https://upload.wikimedia.org/wikipedia/commons/a/ab/F.jpg" }))).toBeDefined();
  });
  it("rejects tiny images and missing data; never throws", () => {
    expect(freeImageFromInfo(info({ thumbwidth: 40, thumbheight: 40 }))).toBeUndefined();
    expect(freeImageFromInfo(undefined)).toBeUndefined();
    expect(freeImageFromInfo({})).toBeUndefined();
  });
  it("strips markup from attribution text and caps its length", () => {
    expect(plain("<script>alert(1)</script>Ann &amp; Bob")).not.toContain("<");
    expect(plain("x".repeat(500)).length).toBe(170);
    expect(plain(undefined)).toBe("");
    expect(freeImageFromInfo(info({}, { Artist: "" }))?.author).toBeNull();
  });
});
