import { Plus } from "lucide-react";
import type { ReactNode } from "react";

export function Question({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <details id={id} className="group border-b border-[color:var(--fr-rule)]">
      <summary className="frn-focus flex cursor-pointer list-none items-center justify-between gap-5 py-5 text-[1.125rem] leading-tight font-semibold tracking-[-0.02em] md:py-6 md:text-[1.35rem] [&::-webkit-details-marker]:hidden">
        {title}
        <Plus
          size={24}
          strokeWidth={1.6}
          className="shrink-0 group-open:rotate-45 motion-safe:transition-transform"
          aria-hidden
        />
      </summary>
      <div className="fr-body pb-6 text-[color:var(--fr-ink-70)] md:pr-10">{children}</div>
    </details>
  );
}
