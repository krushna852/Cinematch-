import Link from "next/link";
import type { Metadata } from "next";
import { can, getIdentity, type Permission } from "@/lib/security/identity";

export const metadata: Metadata = { title: { default: "Admin", template: "%s | Admin | CineMatch AI" }, robots: { index: false, follow: false } };

const NAV: { href: string; label: string; perm: Permission }[] = [
  { href: "/admin", label: "Overview", perm: "admin.overview" },
  { href: "/admin/catalogue", label: "Catalogue", perm: "admin.catalog" },
  { href: "/admin/sync", label: "Metadata sync", perm: "admin.ops" },
  { href: "/admin/media", label: "Poster & trailers", perm: "admin.media" },
  { href: "/admin/analytics", label: "Analytics", perm: "admin.analytics" },
  { href: "/admin/users", label: "Users", perm: "admin.users" },
  { href: "/admin/privacy", label: "Privacy requests", perm: "admin.privacy" },
  { href: "/admin/ml", label: "ML evaluation", perm: "admin.ml" },
  { href: "/admin/models", label: "Model registry", perm: "admin.ml" },
  { href: "/admin/flags", label: "Feature flags", perm: "admin.settings" },
  { href: "/admin/settings", label: "Settings", perm: "admin.settings" },
  { href: "/admin/health", label: "System health", perm: "admin.ops" },
  { href: "/admin/audit", label: "Audit log", perm: "admin.audit" },
  { href: "/admin/roles", label: "Roles", perm: "admin.roles" },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const id = await getIdentity();
  const links = NAV.filter((n) => can(id, n.perm)); // cosmetic only: the server re-checks on every page and API call
  return (
    <div className="md:grid md:grid-cols-[210px_1fr] md:gap-8">
      <aside aria-label="Admin sections" className="panel mb-6 self-start p-3 md:sticky md:top-24 md:mb-0">
        <p className="font-display text-lg font-semibold">Administration</p>
        <nav className="mt-2 flex gap-2 overflow-x-auto md:flex-col">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="btn btn-ghost justify-start whitespace-nowrap">
              {l.label}
            </Link>
          ))}
        </nav>
      </aside>
      <section className="min-w-0">{children}</section>
    </div>
  );
}
