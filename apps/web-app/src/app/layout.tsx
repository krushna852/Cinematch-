import type { Metadata, Viewport } from "next";
import { Inter, Sora } from "next/font/google";
import Link from "next/link";
import { AppInstallProvider, InstallButton } from "@/components/layout/app-install";
import { Brand } from "@/components/layout/brand";
import { BottomNav, DesktopNav } from "@/components/layout/site-nav";
import { PwaRegister } from "@/components/layout/pwa-register";
import { HeaderSearch } from "@/components/layout/search-box";
import { SessionBootstrap } from "@/components/layout/session-bootstrap";
import { CardWatchlistProvider } from "@/components/movie/card-watchlist";
import { getIdentity } from "@/lib/security/identity";
import { getEnv } from "@/lib/env";
import { traktConfigured } from "@/lib/trakt/gateway";
import { getAdminRepo } from "@/lib/store/backend";
import "./globals.css";
import "./cinema.css";

// Every page depends on the visitor (guest/session cookies) and on runtime secrets, so nothing is prerendered at build time.
// This keeps `next build` independent of the production environment variables, which the host injects at run time.
export const dynamic = "force-dynamic";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const sora = Sora({ subsets: ["latin"], variable: "--font-sora", display: "swap", weight: ["600", "700"] });

export const metadata: Metadata = {
  title: { default: "CineMatch AI | Cinema discovery", template: "%s | CineMatch AI" },
  description: "Discover movies that match your taste. Every recommendation tells you why.",
  applicationName: "CineMatch AI",
  manifest: "/manifest.webmanifest",
  icons: { icon: [{ url: "/icon.svg", type: "image/svg+xml" }, { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }], apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }] },
  appleWebApp: { capable: true, title: "CineMatch", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = { themeColor: "#05070D", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [id, announcement] = await Promise.all([getIdentity(), getAdminRepo().getSetting("announcement")]);
  const isProduction = getEnv().APP_ENV === "production";
  return (
    <html lang="en" className={`${inter.variable} ${sora.variable}`}>
      <body>
        <a href="#main" className="skip-link">Skip to content</a>
        <AppInstallProvider>
          <header className="site-header">
            <div className="site-width site-header-inner">
              <Link href="/" className="inline-flex min-h-11 items-center" aria-label="CineMatch AI home"><Brand /></Link>
              <DesktopNav />
              <HeaderSearch />
              <div className="site-header-actions">
                <InstallButton header />
                <Link href={id.kind === "user" ? "/profile" : "/signin"} className="btn btn-secondary header-signin">
                  {id.kind === "user" ? "Profile" : "Sign in"}
                </Link>
              </div>
            </div>
          </header>
          {!isProduction ? (
            <div role="status" className="border-b border-line bg-surface-1 px-4 py-1.5 text-center text-xs text-ink-2" data-testid="dev-banner">
              {traktConfigured()
                ? "Development mode: titles are real MovieLens records; posters and banners come from Trakt, with original CineMatch illustrations as fallback."
                : "Development mode: titles are real MovieLens records; posters are original CineMatch illustrations, not official artwork."}
            </div>
          ) : null}
          {announcement ? (
            <div role="status" className="border-b border-line bg-surface-2 px-4 py-2 text-center text-sm" data-testid="announcement">
              {announcement}
            </div>
          ) : null}
          <SessionBootstrap>
            <CardWatchlistProvider>
              <main id="main" tabIndex={-1} className="site-main site-width">{children}</main>
            </CardWatchlistProvider>
          </SessionBootstrap>
          <footer className="site-footer">
            <div className="site-width footer-layout">
              <div className="footer-copy">
                <Brand />
                <p>
                  Movie recommendations powered by MovieLens data from GroupLens. Release dates from Wikidata; posters and trending data via Trakt; licensed photos from Wikimedia Commons.
                  CineMatch AI recommends films; it never streams or hosts them. Full credits are on the Credits page.
                </p>
              </div>
              <nav aria-label="Footer" className="footer-nav">
                <Link href="/about">About</Link>
                <Link href="/how-it-works">How it works</Link>
                <Link href="/settings">Settings</Link>
                <Link href="/credits">Credits</Link>
                <Link href="/privacy">Privacy</Link>
              </nav>
            </div>
          </footer>
          <BottomNav />
        </AppInstallProvider>
        <PwaRegister />
      </body>
    </html>
  );
}
