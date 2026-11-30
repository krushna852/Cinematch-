import type { ReactNode } from "react";

export function PageIntro({ title, children, icon, tone = "discovery" }: {
  title: string;
  children?: ReactNode;
  icon?: ReactNode;
  tone?: "discovery" | "recommendation";
}) {
  return (
    <header className="page-intro" data-tone={tone}>
      {icon ? <span className="page-intro-icon" aria-hidden="true">{icon}</span> : null}
      <h1>{title}</h1>
      {children ? <div className="page-intro-copy">{children}</div> : null}
    </header>
  );
}
