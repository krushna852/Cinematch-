import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import type { ReactNode } from "react";
import { StatePanel } from "@/components/states";
import { can, getIdentity, type Permission } from "@/lib/security/identity";

/** Server-side page guard. The API routes enforce the same permissions independently (HTTP 401/403). */
export async function AdminGuard({ permission, children }: { permission: Permission; children: ReactNode }) {
  const id = await getIdentity();
  if (id.kind !== "user") {
    return (
      <StatePanel page icon={<ShieldAlert aria-hidden />} title="Sign in required" action={<Link href="/signin" className="btn btn-primary">Sign in</Link>}>
        <span data-testid="admin-signin-required">The admin area is only available to authorised staff.</span>
      </StatePanel>
    );
  }
  if (!can(id, permission)) {
    return (
      <StatePanel page icon={<ShieldAlert aria-hidden />} title="Unauthorized" action={<Link href="/" className="btn btn-secondary">Go home</Link>}>
        <span data-testid="admin-forbidden">Your role does not allow access to this section.</span>
      </StatePanel>
    );
  }
  return <>{children}</>;
}
