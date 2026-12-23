import { cn } from "@/lib/utils";

/**
 * The width, edges and top gap every page of the signed-in app shares, so the
 * title and the main action stay put as somebody moves between pages. The few
 * pages with a width of their own are named, with the reason, in
 * page-frame.test.ts.
 */
export function PageFrame({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("mx-auto w-full max-w-6xl px-4 py-6 md:px-6 md:py-8", className)}>
      {children}
    </div>
  );
}
