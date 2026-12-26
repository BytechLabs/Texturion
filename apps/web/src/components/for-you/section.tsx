import { SECTION_LABEL_CLASS } from "@/components/ui/section-label";
import { cn } from "@/lib/utils";

/**
 * A labeled section on the landing screen: small label + count, then
 * the calm card list.
 *
 * `count` is omitted for ambient sections (Recent calls) — a history count is
 * not a workload number.
 *
 * #287: extracted from `for-you-view.tsx` when the outstanding-quotes queue
 * became its own module. One definition rather than two, because two sections
 * on one screen with separately-maintained chrome is the exact drift the
 * dashboard's measure headings had (#540).
 */
export function Section({
  label,
  count,
  note,
  children,
}: {
  label: string;
  count?: number;
  /** What the rows add up to, where that says more than how many there are. */
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h2 className={cn(SECTION_LABEL_CLASS, "flex items-baseline gap-2 px-1 pb-2")}>
        {label}
        {note && <span className="ml-auto tabular-nums">{note}</span>}
        {count !== undefined && count > 0 && (
          <span className="tabular-nums">{count}</span>
        )}
      </h2>
      <div className="overflow-hidden rounded-app-card border border-app-line bg-app-paper">
        {children}
      </div>
    </section>
  );
}
