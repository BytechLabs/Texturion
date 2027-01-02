"use client";

import { avatarInitials } from "@loonext/shared";
import { ArrowRight, ChevronDown } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";

import { useLeaveTransition } from "@/components/ui/motion";
import { useT } from "@/i18n/provider";
import { cn } from "@/lib/utils";

const ROW =
  "flex w-full min-w-0 items-center gap-3 px-4 py-3 text-left transition-colors duration-150 ease-out hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** Red for what failed or was missed, amber for what somebody should look at, ink for what nobody has heard yet. */
type Tone = "failed" | "check" | "new";

const TONE_TEXT = { failed: "text-app-clay", check: "text-warning", new: "text-app-ink" } as const satisfies Record<Tone, string>;

const SIGN = {
  failed: "bg-app-clay/10 text-app-clay dark:bg-app-clay/15",
  check: "bg-warning/10 text-warning dark:bg-warning/15",
  quiet: "bg-app-line text-app-muted",
} as const;

/** Who or what, and one line about it. Pressing it opens the thing itself. */
export function Row({
  lead,
  title,
  chip,
  badge,
  detail,
  tone,
  quiet = false,
  figure,
  className,
  ...opens
}: {
  lead?: React.ReactNode;
  title: string;
  /** Loud for a new customer, quiet for a fact. */
  chip?: { says: string; quiet?: boolean };
  /** A sign the lists of calls and customers show too. */
  badge?: React.ReactNode;
  detail?: React.ReactNode;
  /** The detail is something wrong, or new. */
  tone?: Tone;
  /** Somebody else sees to it, so it steps back behind the reader's own. */
  quiet?: boolean;
  figure?: React.ReactNode;
  className?: string;
} & ({ href: string } | { onOpen: () => void })) {
  const content = (
    <>
      {lead}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          {/* A chip that doesn't fit beside the name goes under it, and the name stays whole. */}
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className={cn("max-w-full truncate text-[13.5px] font-semibold", quiet ? "text-app-muted" : "text-app-ink")}>{title}</span>
            {chip && (
              <span
                className={cn(
                  "max-w-full truncate rounded-full px-2 py-[2px] text-[10.5px] font-semibold",
                  chip.quiet ? SIGN.quiet : "bg-app-tint text-app-olive-deep dark:text-app-lime",
                )}
              >
                {chip.says}
              </span>
            )}
            {badge}
          </span>
          {figure && <span className="shrink-0 text-[11.5px] text-app-muted-2">{figure}</span>}
        </span>
        {detail && (
          <span className={cn("mt-0.5 block truncate text-[12.5px]", tone ? cn("font-medium", TONE_TEXT[tone]) : "text-app-muted")}>
            {detail}
          </span>
        )}
      </span>
    </>
  );
  const row = cn(ROW, quiet && "dark:[--app-muted:var(--app-muted-2)]", className);
  if ("href" in opens) return <Link href={opens.href} className={row}>{content}</Link>;
  return <button type="button" onClick={() => opens.onOpen()} className={row}>{content}</button>;
}

/** A row ticked off where it stands. The box is its own button, beside the one that opens the thing. */
export function TickRow({
  label,
  busy,
  onTick,
  children,
}: {
  label: string;
  busy: boolean;
  onTick: () => void;
  children: React.ReactNode;
}) {
  const { leaving, leave } = useLeaveTransition();
  return (
    <div className={cn("flex items-center", leaving && "app-motion-row-leave")}>
      <button
        type="button"
        onClick={() => leave(onTick)}
        disabled={busy}
        aria-label={label}
        className="group ml-4 grid size-9 shrink-0 place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      >
        <span className="size-5 rounded-[6px] border-[1.6px] border-app-muted-2 transition-colors group-hover:border-app-olive" />
      </button>
      {children}
    </div>
  );
}

/** A flat single-tone avatar. */
export function Avatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="grid size-9 shrink-0 place-items-center rounded-full bg-app-tint text-[12px] font-semibold text-app-olive-deep"
    >
      {avatarInitials(name)}
    </span>
  );
}

/** Stands where the face would, for a row that is about something else. */
export function Sign({ icon: Icon, tone = "quiet" }: { icon: LucideIcon; tone?: keyof typeof SIGN }) {
  return (
    <span aria-hidden className={cn("grid size-9 shrink-0 place-items-center rounded-full", SIGN[tone])}>
      <Icon className="size-4" strokeWidth={1.75} />
    </span>
  );
}

/** Where the rest of a list is. */
export function SeeAll({ label, href }: { label: string; href: string }) {
  return (
    <Link href={href} className={cn(ROW, "gap-1 py-2.5 text-[13px] font-medium text-app-muted")}>
      {label}
      <ArrowRight className="size-3.5" strokeWidth={1.75} aria-hidden />
    </Link>
  );
}

/** #306: a list that shows fewer than it holds says how many. */
export function ShowAll({ count, onShow }: { count: number; onShow: () => void }) {
  const t = useT();
  return (
    <button type="button" onClick={onShow} className={cn(ROW, "gap-1 py-2.5 text-[13px] font-medium text-app-muted")}>
      {t("quotes.showAll", { count: String(count) })}
      <ChevronDown className="size-3.5" strokeWidth={1.75} aria-hidden />
    </button>
  );
}
