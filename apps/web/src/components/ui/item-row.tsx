import { ChevronDown, ChevronRight, ExternalLink } from "lucide-react";
import Link from "next/link";

import { cn } from "@/lib/utils";

/**
 * One thing in a list: who it is, a line about it, one figure and one state.
 * There is no slot for a button. Pressing the row opens what can be done with the
 * thing, so a list never repeats the same actions on every line. A row with nothing
 * to open leaves out `onOpen` and draws no arrow.
 */
export function ItemRow({
  leading,
  title,
  detail,
  value,
  state,
  onOpen,
  href,
  isCurrent = false,
  isExpanded,
  isExternal = false,
  disabled = false,
  className,
}: {
  leading?: React.ReactNode;
  title: React.ReactNode;
  detail?: React.ReactNode;
  value?: React.ReactNode;
  state?: React.ReactNode;
  onOpen?: () => void;
  /** The page the row opens, when it opens one. `onOpen` runs as it leaves. */
  href?: string;
  /** The row the keyboard is on. */
  isCurrent?: boolean;
  /** Set on a row that unfolds what is under it: whether that shows now. */
  isExpanded?: boolean;
  /** The row leaves for another website. */
  isExternal?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  let Arrow = isExpanded === undefined ? ChevronRight : ChevronDown;
  if (isExternal) Arrow = ExternalLink;
  const content = (
    <>
      {leading}
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 text-sm font-medium break-words">{title}</span>
          {state}
        </span>
        {detail && <span className="block text-sm text-muted-foreground">{detail}</span>}
      </span>
      {value && <span className="shrink-0 text-sm font-medium tabular-nums">{value}</span>}
      {(onOpen ?? href) !== undefined && (
        <Arrow
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform duration-150",
            isExpanded && "rotate-180",
          )}
          strokeWidth={1.75}
          aria-hidden
        />
      )}
    </>
  );
  const shape = cn("flex min-h-[44px] w-full items-center gap-3 py-3 text-left", className);

  const pressable = cn(
    shape,
    isCurrent && "bg-accent/60",
    "transition-colors duration-150 ease-out hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
  );

  if (href) {
    return (
      <Link
        href={href}
        onClick={onOpen}
        aria-current={isCurrent ? "true" : undefined}
        className={pressable}
      >
        {content}
      </Link>
    );
  }
  if (!onOpen) return <div className={shape}>{content}</div>;
  return (
    <button
      type="button"
      disabled={disabled}
      aria-expanded={isExpanded}
      onClick={onOpen}
      className={pressable}
    >
      {content}
    </button>
  );
}
