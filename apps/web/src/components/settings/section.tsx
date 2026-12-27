"use client";

/*
 * #228: the directive above is a formality, not a rendering change. Every one of
 * this file's importers is already a `"use client"` module — the settings pages,
 * the cards, the task views — so it was compiled into the client bundle either
 * way, and it uses no server-only API. Stating it is what lets the two sentences
 * below reach `useT()` instead of staying the last hardcoded strings on a screen
 * whose every other card has been extracted.
 */

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useId } from "react";

import { useT } from "@/i18n/provider";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Switch } from "@/components/ui/switch";

/**
 * Shared scaffolding for every settings detail page (G8): mobile back link
 * to the stacked section list, page heading, and bordered cards (no shadows —
 * G2 border-first surfaces).
 */
export function SettingsPage({
  id,
  title,
  description,
  actions,
  children,
}: {
  /** #719: the settings search scrolls to this when a page has no card of its own to name. */
  id?: string;
  title: string;
  description?: string;
  /** What else the page does, in its header. */
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const t = useT();
  return (
    // §3.6: one concern per page, editorial whitespace — 32px between the page
    // header and the section stack.
    <div id={id} className="space-y-8">
      <div className="space-y-1.5">
        <Link
          href="/settings"
          className="mb-2 inline-flex min-h-[44px] items-center gap-1 text-sm text-muted-foreground transition-colors duration-150 ease-out hover:text-foreground lg:hidden"
        >
          <ChevronLeft className="size-4" strokeWidth={1.75} aria-hidden />
          {t("settingsMore.settingsHeading")}
        </Link>
        <PageHeader className="gap-y-4" title={title} description={description} secondary={actions} />
      </div>
      {children}
    </div>
  );
}

/** The one switch a card is about, beside its title. */
export interface CardSwitch {
  checked: boolean;
  disabled: boolean;
  onCheckedChange: (next: boolean) => void;
}

export function SettingsCard({
  id,
  title,
  description,
  toggle,
  note,
  children,
  footer,
  className,
}: {
  id?: string;
  title?: string;
  description?: string;
  /** Named by the title, so the card doesn't say its name twice. */
  toggle?: CardSwitch;
  /** Under the title and its switch. */
  note?: React.ReactNode;
  /** Leave it empty while the switch is off, and only the title and switch are drawn. */
  children?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}) {
  const toggleId = useId();
  const hasHeader = Boolean(title || description);
  return (
    // §2.4 border-first, no card shadow. Interior rules use the softer
    // stone-100 divider (§2.1 border-subtle) so the header/footer splits almost
    // disappear while the card edge stays crisp.
    <section id={id} className={cn("rounded-lg border bg-card", className)}>
      {hasHeader && (
        <div
          className={cn("px-5 py-4 sm:px-6", children && "border-b border-border-subtle")}
        >
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0 space-y-1">
              {/* Section heading — 18px/600, the confident §3.6 rung. */}
              {title && (
                <h2 className="text-[1.0625rem] font-semibold tracking-tight">
                  {toggle ? <label htmlFor={toggleId}>{title}</label> : title}
                </h2>
              )}
              {description && (
                <p className="text-sm text-muted-foreground">{description}</p>
              )}
            </div>
            {toggle && (
              <Switch id={toggleId} className="tap-target" {...toggle} />
            )}
          </div>
          {note}
        </div>
      )}
      {children && <div className="px-5 py-5 sm:px-6">{children}</div>}
      {footer && (
        <div className="border-t border-border-subtle bg-muted/30 px-5 py-3.5 sm:px-6">
          {footer}
        </div>
      )}
    </section>
  );
}
