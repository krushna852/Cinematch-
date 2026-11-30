"use client";

import { Bookmark, Compass, Home, Search, Sparkles, User } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Home", icon: Home },
  { href: "/discover", label: "Discover", icon: Compass },
  { href: "/search", label: "Search", icon: Search },
  { href: "/feed", label: "For You", icon: Sparkles },
  { href: "/watchlist", label: "Watchlist", icon: Bookmark },
  { href: "/profile", label: "Profile", icon: User },
] as const;

function active(path: string, href: string) {
  if (href === "/") return path === "/";
  if (href === "/discover" && /^\/(mood|collections|latest)(\/|$)/.test(path)) return true;
  return path === href || path.startsWith(`${href}/`);
}

export function DesktopNav() {
  const path = usePathname();
  return (
    <nav aria-label="Primary" className="desktop-nav">
      {LINKS.slice(0, 5).map(({ href, label }) => (
        <Link key={href} href={href} aria-current={active(path, href) ? "page" : undefined} className="desktop-nav-link">
          {href === "/search" ? "Browse" : label}
        </Link>
      ))}
    </nav>
  );
}

export function BottomNav() {
  const path = usePathname();
  return (
    <nav aria-label="Primary mobile" className="bottom-nav">
      <ul>
        {LINKS.map(({ href, label, icon: Icon }) => (
          <li key={href}>
            <Link href={href} aria-current={active(path, href) ? "page" : undefined} className="bottom-nav-link">
              <Icon size={19} strokeWidth={1.7} aria-hidden />
              <span>{label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
