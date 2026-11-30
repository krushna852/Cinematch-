import { PageIntro } from "@/components/layout/page-intro";
import type { ReactNode } from "react";

export function AdminPage({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return (
    <div>
      <PageIntro title={title}>{intro}</PageIntro>
      <div className="mt-6 space-y-6">{children}</div>
    </div>
  );
}

export function StatGrid({ items }: { items: { label: string; value: string | number; note?: string }[] }) {
  return (
    <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((i) => (
        <div key={i.label} className="panel p-4">
          <dt className="text-sm text-ink-2">{i.label}</dt>
          <dd className="font-display mt-1 text-2xl font-bold tabular-nums">{typeof i.value === "number" ? i.value.toLocaleString() : i.value}</dd>
          {i.note ? <dd className="mt-1 text-xs text-ink-3">{i.note}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = `sec-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="panel p-5">
      <h2 id={id} className="font-semibold">
        {title}
      </h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="text-sm text-ink-2" data-testid="admin-empty">
      {children}
    </p>
  );
}

export function DataTable({ caption, columns, rows }: { caption: string; columns: string[]; rows: (string | number | null)[][] }) {
  if (!rows.length) return <Empty>No rows yet.</Empty>;
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={`${caption} (scrollable)`}>
      <table className="w-full text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="text-ink-2">
          <tr>
            {columns.map((c) => (
              <th key={c} scope="col" className="p-2">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-line">
              {r.map((cell, j) => (
                <td key={j} className="p-2 tabular-nums">
                  {cell === null ? "-" : typeof cell === "number" ? cell.toLocaleString() : cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const fmtTime = (unix: number) => new Date(unix * 1000).toISOString().replace("T", " ").slice(0, 19) + " UTC";
