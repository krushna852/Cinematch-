import type { NextConfig } from "next";

// Hostinger always builds Next.js with output "standalone" and requires a plain exported object
// (not a function). next.config.cjs is silently ignored there, so keep this file as .ts/.mjs.
const config: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  reactStrictMode: true,
  // Dev-only: Next 16 blocks cross-origin dev resources unless allow-listed.
  allowedDevOrigins: ["127.0.0.1"],
  // node:sqlite is a Node built-in used only by the local development adapter.
  serverExternalPackages: [],
  images: {
    // No remote image hosts are enabled: TMDB stays disabled until written permission covers
    // this ML product, and Commons images are rendered directly (already sized by the API).
    // An approved provider's host must be added here and to the CSP in src/proxy.ts together.
    remotePatterns: [],
    formats: ["image/avif", "image/webp"],
  },
  async headers() {
    // Static security headers. The nonce-based Content-Security-Policy is set per request in src/proxy.ts.
    return [
      {
        // The service worker must always be revalidated so a fixed worker reaches users promptly.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, max-age=0, must-revalidate" },
          { key: "Content-Type", value: "text/javascript; charset=utf-8" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
        ],
      },
    ];
  },
};

export default config;
