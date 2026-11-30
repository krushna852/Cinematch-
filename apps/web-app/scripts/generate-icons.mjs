// Renders the brand mark to PNG with the project-local Playwright Chromium (no global tools needed).
//   powershell -File scripts\node24.ps1 node apps/web-app/scripts/generate-icons.mjs   (from the repo root)
import path from "node:path";
import fs from "node:fs";

process.env.PLAYWRIGHT_BROWSERS_PATH = path.resolve(import.meta.dirname, "../../../.tools/pw-browsers");
const { chromium } = await import("@playwright/test");

const out = path.resolve(import.meta.dirname, "../public/icons");
fs.mkdirSync(out, { recursive: true });

// `inset` = fraction of the canvas kept clear around the mark. Maskable icons keep the mark inside the 80% safe zone.
const svg = (size, { rounded, inset }) => {
  const s = size, c = s / 2, r = (s * (1 - inset * 2)) * 0.31, stroke = s * 0.078 * (1 - inset * 2) * 1.2, k = r / 10;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">
  <rect width="${s}" height="${s}" ${rounded ? `rx="${s * 0.22}"` : ""} fill="#080D18"/>
  <circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="#36D6C7" stroke-width="${stroke}"/>
  <path transform="translate(${c} ${c}) scale(${k})" d="M-2.5 -4.5v9l7.5 -4.5z" fill="#36D6C7"/>
</svg>`;
};

const targets = [
  ["icon-192.png", 192, { rounded: true, inset: 0.1 }],
  ["icon-512.png", 512, { rounded: true, inset: 0.1 }],
  ["maskable-512.png", 512, { rounded: false, inset: 0.18 }], // full-bleed, mark inside the safe zone
  ["apple-touch-icon.png", 180, { rounded: false, inset: 0.12 }], // iOS applies its own mask
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size, opts] of targets) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0;background:transparent">${svg(size, opts)}</body>`);
  await page.screenshot({ path: path.join(out, name), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  console.log("wrote", name, `${size}x${size}`);
}
await browser.close();
