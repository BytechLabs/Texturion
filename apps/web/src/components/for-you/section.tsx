"use client";

import { ChevronDown } from "lucide-react";
import { createContext, use, useEffect, useId, useRef, useState } from "react";

import { SECTION_LABEL_CLASS } from "@/components/ui/section-label";
import { reducedMotionScrollBehavior } from "@/lib/motion";
import { cn } from "@/lib/utils";

const AsLine = createContext(false);

/** How the panels stood when somebody left the page. A reload forgets. */
const leftAs = new Map<string, unknown>();

/** For a test, which starts the page again and again without a reload. */
export const forgetPanels = () => leftAs.clear();

/** State that Back finds as it was, so somebody can work down a list and not start over after each. */
export function useLeftAs<T>(key: string, initial: T): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(() => (leftAs.has(key) ? (leftAs.get(key) as T) : initial));
  return [
    value,
    (next) => {
      leftAs.set(key, next);
      setValue(next);
    },
  ];
}

/** D262: the panels nobody has opened for good, a line each in one card. */
export function PanelLines({ children }: { children: React.ReactNode }) {
  return (
    <AsLine value>
      <div className="divide-y divide-app-line-soft overflow-hidden rounded-app-card border border-app-line bg-app-paper empty:hidden">
        {children}
      </div>
    </AsLine>
  );
}

/**
 * One panel of For you. As a line it is its name and the one figure that says
 * whether to look, and pressing it opens the rest where it stands.
 */
export function Section({
  id,
  label,
  figure,
  glance,
  alert,
  failure,
  action,
  padded = false,
  startsOpen = false,
  opens = true,
  children,
}: {
  id?: string;
  label: string;
  /** What it adds up to. */
  figure?: React.ReactNode;
  /** The same for the line alone, where the open panel leads with it. */
  glance?: React.ReactNode;
  /** Only for something late. Opened, the rows say it themselves. */
  alert?: string | null;
  /** Only for something that never arrived. It stands in place of `alert`. */
  failure?: string | null;
  /** A control that changes what the panel shows. */
  action?: React.ReactNode;
  /** Pads the content; panels made of rows pad each row instead. */
  padded?: boolean;
  /** Somebody followed a link to this panel. */
  startsOpen?: boolean;
  /** False when the figure is all there is: one plain row, with nothing to press. */
  opens?: boolean;
  children: React.ReactNode;
}) {
  const asLine = use(AsLine);
  const bodyId = useId();
  const [wasOpen, setOpen] = useLeftAs(`open ${label}`, false);
  const [pressed, setPressed] = useState(false);
  const open = wasOpen || (startsOpen && !pressed);
  const section = useRef<HTMLElement>(null);
  const wrong = failure ?? alert;
  const body = padded ? "p-4" : "divide-y divide-app-line";

  // Low on a phone the rows open behind the bar, and it looks as if nothing happened.
  // The page grows a moment after the panel does, and can't scroll past its old end until then.
  useEffect(() => {
    if (!(startsOpen || (asLine && open && pressed))) return;
    const timer = window.setTimeout(() => {
      section.current?.scrollIntoView({ behavior: reducedMotionScrollBehavior(), block: "nearest" });
    }, 100);
    return () => window.clearTimeout(timer);
  }, [asLine, open, pressed, startsOpen]);

  function toggle() {
    setPressed(true);
    setOpen(!open);
  }

  if (!opens) {
    return (
      <section id={id} className={cn(!asLine && "rounded-app-card border border-app-line bg-app-paper")}>
        <div className="flex min-h-12 items-center gap-2 px-4 py-2 text-[13.5px]">
          <h2 className="min-w-0 flex-1 font-medium text-app-ink">{label}</h2>
          <span className="shrink-0 tabular-nums text-app-muted">{figure}</span>
          {/* Keeps the figures under each other. */}
          {asLine && <span className="size-4 shrink-0" aria-hidden />}
        </div>
      </section>
    );
  }

  if (asLine) {
    return (
      <section id={id} ref={section} className="scroll-mb-24 lg:scroll-mb-4">
        <h2>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={toggle}
            className="flex min-h-12 w-full items-center gap-2 px-4 py-2 text-left transition-colors duration-150 ease-out hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-medium text-app-ink">{label}</span>
              {wrong && !open && (
                <span className={cn("mt-0.5 block text-[12px] font-medium", failure ? "text-app-clay" : "text-warning")}>{wrong}</span>
              )}
            </span>
            <span className="min-w-0 max-w-[50%] truncate text-[13.5px] tabular-nums text-app-muted">
              {figure ?? (open ? null : glance)}
            </span>
            <ChevronDown
              className={cn("size-4 shrink-0 text-app-muted-2 transition-transform duration-150", open && "rotate-180")}
              strokeWidth={1.75}
              aria-hidden
            />
          </button>
        </h2>
        <div id={bodyId} hidden={!open} className="border-t border-app-line-soft bg-app-inset">
          {open && (
            <>
              {action && <div className="flex justify-end px-4 pt-3">{action}</div>}
              <div className={body}>{children}</div>
            </>
          )}
        </div>
      </section>
    );
  }

  return (
    <section id={id} ref={section} className="scroll-mb-24 lg:scroll-mb-4">
      <h2 className={cn(SECTION_LABEL_CLASS, "flex items-baseline gap-2 px-1 pb-2")}>
        {label}
        {(action ?? figure) !== undefined && <span className="ml-auto tabular-nums">{action ?? figure}</span>}
      </h2>
      <div className={cn("overflow-hidden rounded-app-card border border-app-line bg-app-paper", body)}>
        {children}
      </div>
    </section>
  );
}
