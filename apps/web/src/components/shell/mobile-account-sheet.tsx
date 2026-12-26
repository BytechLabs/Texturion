"use client";

import { useConfirmLeaving } from "@/lib/softphone/leave-call";

import { useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  Check,
  ChevronDown,
  LogOut,
  Monitor,
  Moon,
  Settings,
  Sun,
  Trash2,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { MarkAllRead, NotificationFeed } from "@/components/notifications/notification-bell";
import { SECTION_LABEL_CLASS } from "@/components/ui/section-label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { CountPill } from "@/components/ui/count-pill";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useT } from "@/i18n/provider";
import {
  useMarkAllNotificationsRead,
  useNotificationsUnreadCount,
} from "@/lib/api/notifications";
import { useActiveCompany } from "@/lib/company/provider";
import { endSessionOnThisDevice } from "@/lib/auth/end-session";
import { cn } from "@/lib/utils";


import { ROLE_LABEL_KEYS } from "./nav";
import { companyInitials, WorkspaceNumbers } from "./workspace-bits";
import { avatarInitials, roleHasCapability } from "@loonext/shared";

/** Count above this renders as `9+` (the calm numeral cap, §1.3). */
function cap(n: number): string {
  return n > 9 ? "9+" : `${n}`;
}

/** #228: the catalogue key rather than the word — a module constant cannot
 *  call the hook, so each option carries its name and the sheet resolves it. */
const THEME_OPTIONS = [
  { value: "system", labelKey: "shell.themeSystem", icon: Monitor },
  { value: "light", labelKey: "shell.themeLight", icon: Sun },
  { value: "dark", labelKey: "shell.themeDark", icon: Moon },
] as const;

/**
 * #100: the account-sheet BODY — everything the retired mobile top header
 * carried: the account row, the workspace switcher (when the account belongs
 * to several), the copyable business number(s), the notifications feed
 * (inline, expandable, with the unread count), the theme choice, Settings,
 * and Sign out. A plain component (no portal) so it renders under test; the
 * exported sheet below wraps it in the bottom Sheet.
 */
export function MobileAccountSheetBody({
  onClose,
  onNavigateClose,
  onFeedOpened,
}: {
  /** Close the host sheet (navigation rows, workspace switch). */
  onClose: () => void;
  /**
   * Close the sheet WITHOUT the dismiss-marks-read gesture — used when opening
   * ONE notification, whose own onSelect advances the read watermark to just
   * that item. Routing this through onClose (mark-all-read) would wrongly mark
   * newer notifications read too (mirrors the desktop bell's separate path).
   */
  onNavigateClose: () => void;
  /** The notifications feed was expanded — the host arms dismiss-marks-read. */
  onFeedOpened: () => void;
}) {
  const t = useT();
  const { membership, memberships, closedWorkspaces, switchCompany, displayName, companyId, role } =
    useActiveCompany();
  const confirmLeaving = useConfirmLeaving();
  const unread = useNotificationsUnreadCount();
  const { theme, setTheme } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [feedOpen, setFeedOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const count = unread.data?.count ?? 0;
  const multi = memberships.length + closedWorkspaces.length > 1;
  const roleLabelKey = ROLE_LABEL_KEYS[role];

  function toggleFeed() {
    setFeedOpen((current) => {
      const next = !current;
      if (next) onFeedOpened();
      return next;
    });
  }

  async function signOut() {
    setSigningOut(true);
    // Hand this browser's push subscription back FIRST (#264) — while the
    // session that owns it still exists. Otherwise the next person to sign in
    // on this phone keeps getting your customers' messages.
    // endSessionOnThisDevice returns signOut()'s own { error } (and can throw on
    // a network failure) — a swallowed failure left the user still signed in with
    // nothing on screen.
    try {
      const { error } = await endSessionOnThisDevice(companyId);
      if (error) throw error;
    } catch {
      setSigningOut(false);
      toast.error(t("shell.signOutFailed"));
      return;
    }
    queryClient.clear();
    router.push("/login");
  }

  // #116: rows follow the For You card-row recipe exactly (for-you-view.tsx):
  // 13.5px semibold ink, gap-3, px-4 py-3, hover fill — inside a grouped
  // hairline card, not floating menu items.
  const rowClass =
    "flex w-full items-center gap-3 px-4 py-3 text-left text-[13.5px] font-semibold text-app-ink transition-colors duration-150 ease-out hover:bg-app-line-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  // The For You section label recipe, verbatim.
  const labelClass =
    cn(SECTION_LABEL_CLASS, "flex items-baseline gap-2 px-1 pb-2");
  // The grouped elevated card (flat, hairline border) with quiet row dividers.
  const cardClass =
    "overflow-hidden rounded-app-card border border-app-line bg-app-paper divide-y divide-app-line-soft";

  return (
    <>
      <div className="border-b border-app-line-soft px-4 py-3">
        <div className="flex items-center gap-3">
          <span
            aria-hidden
            className="grid size-10 shrink-0 place-items-center rounded-full bg-app-tint text-[13px] font-semibold text-app-olive-deep"
          >
            {avatarInitials(displayName || membership.name)}
          </span>
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold text-app-ink">
              {displayName || t("shell.you")}
            </p>
            <p className="truncate text-[12px] text-app-muted">
              {roleLabelKey ? t(roleLabelKey) : membership.name}
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-5 px-4 py-4">
        {/* Workspace switcher — only when the account belongs to several. */}
        {multi && (
          <section aria-label={t("shell.workspaces")}>
            <h2 className={labelClass}>{t("shell.workspaces")}</h2>
            <div className={cardClass}>
              {memberships.map((m) => (
                <button
                  key={m.company_id}
                  type="button"
                  className={rowClass}
                  onClick={() => {
                    if (m.company_id === companyId) {
                      onClose();
                      return;
                    }
                    const switchWorkspace = () => {
                      switchCompany(m.company_id);
                      onClose();
                    };
                    confirmLeaving(t("shell.switchWorkspace"), switchWorkspace);
                  }}
                >
                  <span
                    aria-hidden
                    className="grid size-7 shrink-0 place-items-center rounded-[8px] bg-app-tint text-[11px] font-semibold text-app-olive-deep"
                  >
                    {companyInitials(m.name)}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{m.name}</span>
                  {m.company_id === membership.company_id && (
                    <Check
                      className="size-4 shrink-0 text-primary"
                      strokeWidth={1.75}
                      aria-hidden
                    />
                  )}
                </button>
              ))}
              {closedWorkspaces.map(({ company_id, name }) => (
                <button
                  key={company_id}
                  type="button"
                  className={rowClass}
                  onClick={() =>
                    confirmLeaving(t("shell.switchWorkspace"), () => {
                      router.push("/onboarding/closed");
                      onClose();
                    })
                  }
                >
                  <span
                    aria-hidden
                    className="grid size-7 shrink-0 place-items-center rounded-[8px] bg-app-tint text-[11px] font-semibold text-app-olive-deep"
                  >
                    {companyInitials(name)}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  <span className="text-[12px] font-normal text-app-muted">
                    {t("shell.workspaceClosed")}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* One grouped card, exactly like a For You section: the business
            number(s), the notifications row (+ inline feed), and Settings. */}
        <div className={cardClass}>
          <section
            aria-label={t("shell.businessNumbers")}
            className="px-4 py-3"
          >
            <WorkspaceNumbers />
          </section>

          <section aria-label={t("shell.notifications")}>
            <div className="relative flex items-center transition-colors duration-150 ease-out hover:bg-app-line-soft">
              <button
                type="button"
                // The whole line opens the list, except the one button that lies over it.
                className={cn(
                  rowClass,
                  "w-auto min-w-0 flex-1 after:absolute after:inset-0 hover:bg-transparent",
                )}
                aria-expanded={feedOpen}
                onClick={toggleFeed}
              >
                <Bell
                  className="size-4 shrink-0 text-app-muted-2"
                  strokeWidth={1.75}
                  aria-hidden
                />
                <span className="min-w-0 flex-1">{t("shell.notifications")}</span>
                {/* Open, every unread line has its own dot. */}
                {count > 0 && !feedOpen && (
                  <CountPill aria-label={t("shell.unreadCount", { count })}>
                    {cap(count)}
                  </CountPill>
                )}
              </button>
              {feedOpen && <MarkAllRead className="relative" />}
              <ChevronDown
                className={cn(
                  "mr-4 ml-1 size-4 shrink-0 text-app-muted-2 transition-transform duration-150",
                  feedOpen && "rotate-180",
                )}
                strokeWidth={1.75}
                aria-hidden
              />
            </div>
            {feedOpen && (
              <div className="border-t border-app-line-soft">
                <NotificationFeed
                  active={feedOpen}
                  isInline
                  onNavigate={onNavigateClose}
                />
              </div>
            )}
          </section>

          <Link href="/contacts" className={rowClass} onClick={onClose}>
            <Users
              className="size-4 shrink-0 text-app-muted-2"
              strokeWidth={1.75}
              aria-hidden
            />
            {t("shell.navContacts")}
          </Link>


          <Link href="/settings" className={rowClass} onClick={onClose}>
            <Settings
              className="size-4 shrink-0 text-app-muted-2"
              strokeWidth={1.75}
              aria-hidden
            />
            {t("shell.navSettings")}
          </Link>
          {roleHasCapability(role, "records.delete") && (
            <Link href="/trash" className={rowClass} onClick={onClose}>
              <Trash2 className="size-4 shrink-0 text-app-muted-2" aria-hidden />
              {t("shell.navTrash")}
            </Link>
          )}
        </div>

        {/* Theme — the inbox filter-bar segmented control, verbatim: a stone
            track with the lifted white active pill (never bordered boxes). */}
        <section aria-label={t("shell.theme")}>
          <h2 className={labelClass}>{t("shell.theme")}</h2>
          <SegmentedControl
            fill
            ariaLabel={t("shell.theme")}
            value={theme ?? "system"}
            onChange={setTheme}
            options={THEME_OPTIONS.map((option) => {
              const Icon = option.icon;
              return {
                value: option.value,
                label: t(option.labelKey),
                icon: (
                  <Icon className="size-3.5" strokeWidth={1.75} aria-hidden />
                ),
              };
            })}
          />
        </section>

        {/* Sign out — its own quiet card, separated from the everyday rows. */}
        <div className={cardClass}>
          <button
            type="button"
            className={cn(rowClass, "disabled:opacity-60")}
            onClick={() => {
              confirmLeaving(t("shell.signOut"), () => void signOut());
            }}
            disabled={signingOut}
          >
            <LogOut
              className="size-4 shrink-0 text-app-muted-2"
              strokeWidth={1.75}
              aria-hidden
            />
            {signingOut ? t("shell.signingOut") : t("shell.signOut")}
          </button>
        </div>
      </div>
    </>
  );
}

/**
 * #100: the mobile account sheet — the tab bar's avatar opens it. A bottom
 * sheet (thumb reach) that scrolls internally and is safe-area padded, hosting
 * {@link MobileAccountSheetBody}. Dismissing the sheet AFTER the notifications
 * feed was opened marks all read — the same "I've seen everything" gesture as
 * dismissing the desktop bell popover.
 */
export function MobileAccountSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const unread = useNotificationsUnreadCount();
  const markAllRead = useMarkAllNotificationsRead();
  const count = unread.data?.count ?? 0;

  // Whether the feed was opened at any point in THIS sheet session — the
  // dismiss-marks-read gesture applies only after the user actually looked.
  const viewedFeedRef = useRef(false);

  function handleOpenChange(next: boolean) {
    onOpenChange(next);
    if (!next) {
      if (viewedFeedRef.current && count > 0 && !markAllRead.isPending) {
        markAllRead.mutate();
      }
      viewedFeedRef.current = false;
    }
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent
        side="bottom"
        className="max-h-[85svh] overflow-y-auto rounded-t-2xl border-app-line bg-app-paper p-0 pb-[env(safe-area-inset-bottom)]"
      >
        {/* The visible header lives in the body; these give the Radix dialog
            its accessible name without duplicating the visual row. */}
        <SheetHeader className="sr-only">
          <SheetTitle>{t("shell.accountAndSettings")}</SheetTitle>
          <SheetDescription>
            {t("shell.accountSheetDescription")}
          </SheetDescription>
        </SheetHeader>
        <MobileAccountSheetBody
          onClose={() => handleOpenChange(false)}
          onNavigateClose={() => {
            // Opening one notification already marked it (+ older) read; close
            // WITHOUT the dismiss mark-all-read so newer ones stay unread.
            viewedFeedRef.current = false;
            onOpenChange(false);
          }}
          onFeedOpened={() => {
            viewedFeedRef.current = true;
          }}
        />
      </SheetContent>
    </Sheet>
  );
}
