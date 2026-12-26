import { TriangleAlert } from "lucide-react";

/** What needs somebody on this settings page now: the triangle, one line and what to press. */
export function AttentionNotice({
  children,
  action,
}: Readonly<{ children: React.ReactNode; action?: React.ReactNode }>) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-lg border border-warning/30 bg-warning/10 px-4 py-3"
    >
      <div className="flex min-w-0 flex-[1_1_14rem] gap-3">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" strokeWidth={1.75} aria-hidden />
        <p className="min-w-0 text-sm">{children}</p>
      </div>
      {action}
    </div>
  );
}
