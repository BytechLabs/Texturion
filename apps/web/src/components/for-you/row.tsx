"use client";

import { avatarInitials } from "@loonext/shared";
import { ArrowRight, ChevronDown } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";

import { useT } from "@/i18n/provider";
import { cn } from "@/lib/utils";

const ROW =
  "flex w-full min-w-0 items-center gap-3 px-4 py-3 text-left transition-colors duration-150 ease-out hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** Who or what, and one line about it. Pressing it opens the thing itself. */
export function Row({
  lead,
  title,
  chip,
  detail,
  warn = false,
  figure,
  className,
  ...opens
}: {
  lead?: React.ReactNode;
  title: string;
  chip?: string;
  detail?: React.ReactNode;
  /** The detail is something wrong. */
  warn?: boolean;
  figure?: React.ReactNode;
  className?: string;
} & ({ href: string } | { onOpen: () => void })) {
  const content = (
    <>
      {lead}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="min-w-0 truncate text-[13.5px] font-semibold text-app-ink">{title}</span>
          {chip && (
            <span className="shrink-0 rounded-full bg-app-tint px-2 py-[2px] text-[10.5px] font-semibold text-app-olive-deep">
              {chip}
            </span>
          )}
          {figure && <span className="ml-auto shrink-0 text-[11.5px] text-app-muted-2">{figure}</span>}
        </span>
        {detail && (
          <span className={cn("mt-0.5 block truncate text-[12.5px]", warn ? "font-medium text-app-clay" : "text-app-muted")}>
            {detail}
          </span>
        )}
      </span>
    </>
  );
  if ("href" in opens) return <Link href={opens.href} className={cn(ROW, className)}>{content}</Link>;
  return <button type="button" onClick={() => opens.onOpen()} className={cn(ROW, className)}>{content}</button>;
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
export function Sign({ icon: Icon, warn = false }: { icon: LucideIcon; warn?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-full",
        warn ? "bg-warning/10 text-app-clay dark:bg-warning/15" : "bg-app-inset text-app-muted",
      )}
    >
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
