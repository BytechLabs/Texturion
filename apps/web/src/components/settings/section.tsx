"use client";

/*
 * #228: the directive above is a formality, not a rendering change. Every one of
 * this file's importers is already a `"use client"` module — the settings pages,
 * the cards, the task views — so it was compiled into the client bundle either
 * way, and it uses no server-only API. Stating it is what lets the two sentences
 * below reach `useT()` instead of staying the last hardcoded strings on a screen
 * whose every other card has been extracted.
 */

import { ChevronDown, ChevronLeft } from "lucide-react";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useId, useState } from "react";

import { useT } from "@/i18n/provider";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Switch } from "@/components/ui/switch";
import { onSettingsAnchor } from "@/components/settings/settings-search";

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

/** Opened by pressing its title, by turning its switch on, or by a search for the card. */
function useCardFold(id: string | undefined) {
  const [isOpen, setIsOpen] = useState(false);
  useEffect(
    () => onSettingsAnchor((anchor) => {
      if (anchor === id) setIsOpen(true);
    }),
    [id],
  );
  return [isOpen, setIsOpen] as const;
}

const CardHold = createContext<((change: 1 | -1) => void) | null>(null);

/** Keeps the settings card around it open, while shutting it would lose something. */
export function useKeepsCardOpen(isNeeded: boolean) {
  const hold = useContext(CardHold);
  useEffect(() => {
    if (!isNeeded || !hold) return;
    hold(1);
    return () => hold(-1);
  }, [hold, isNeeded]);
}

export function SettingsCard({
  id,
  title,
  description,
  toggle,
  note,
  notice,
  summary,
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
  /** What needs somebody, shown whether the card is open or not. */
  notice?: React.ReactNode;
  /**
   * What the card is set to now. With it the card starts shut and shows only this line. Leave it
   * out while something in the card is unsaved, and the card can't be shut over it.
   */
  summary?: string;
  /** Leave it empty while the switch is off, and only the title and switch are drawn. */
  children?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}) {
  const toggleId = useId();
  const titleId = useId();
  const lineId = useId();
  const hasHeader = Boolean(title || description);
  const [isOpen, setIsOpen] = useCardFold(id);
  const [holds, setHolds] = useState(0);
  const hold = useCallback((change: 1 | -1) => setHolds((count) => count + change), []);
  const canFold = Boolean(summary && children) && holds === 0;
  const isFolded = canFold && !isOpen;
  const flip = toggle && {
    ...toggle,
    onCheckedChange: (next: boolean) => {
      // Turned on, it shows what goes out from now on.
      setIsOpen(next);
      toggle.onCheckedChange(next);
    },
  };
  let heading: React.ReactNode = title;
  if (canFold) {
    // All of the header opens and shuts the card, except its switch.
    heading = (
      <button
        type="button"
        aria-expanded={!isFolded}
        aria-describedby={isFolded ? lineId : undefined}
        onClick={() => setIsOpen(isFolded)}
        className="min-h-6 align-top text-left outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring"
      >
        {title}
      </button>
    );
  } else if (toggle && !summary) {
    heading = <label htmlFor={toggleId}>{title}</label>;
  }
  return (
    // §2.4 border-first, no card shadow. Interior rules use the softer
    // stone-100 divider (§2.1 border-subtle) so the header/footer splits almost
    // disappear while the card edge stays crisp.
    <section id={id} className={cn("rounded-lg border bg-card", className)}>
      {hasHeader && (
        <div
          className={cn("relative px-5 py-4 sm:px-6", children && !isFolded && "border-b border-border-subtle")}
        >
          <div className="flex items-center gap-4">
            <div className="min-w-0 flex-1 space-y-1">
              {/* Section heading — 18px/600, the confident §3.6 rung. */}
              {title && (
                <h2 id={toggle && titleId} className="text-[1.0625rem] font-semibold tracking-tight">
                  {heading}
                </h2>
              )}
              {isFolded ? (
                <p id={lineId} className="truncate text-sm text-muted-foreground">{summary}</p>
              ) : description && (
                <p className="text-sm text-muted-foreground">{description}</p>
              )}
            </div>
            {canFold && (
              <ChevronDown
                className={cn("size-4 shrink-0 text-muted-foreground", !isFolded && "rotate-180")}
                strokeWidth={1.75}
                aria-hidden
              />
            )}
            {flip && (
              <span className="relative z-10 flex">
                <Switch id={toggleId} className="tap-target" aria-labelledby={titleId} {...flip} />
              </span>
            )}
          </div>
          {!isFolded && note}
          {notice && <div className="relative z-10 pt-3">{notice}</div>}
        </div>
      )}
      {children && !isFolded && (
        <div className="px-5 py-5 sm:px-6">
          <CardHold.Provider value={hold}>{children}</CardHold.Provider>
        </div>
      )}
      {footer && (
        <div className="border-t border-border-subtle bg-muted/30 px-5 py-3.5 sm:px-6">
          {footer}
        </div>
      )}
    </section>
  );
}
