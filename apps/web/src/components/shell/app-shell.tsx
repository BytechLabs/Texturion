"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useState } from "react";

import { CallBar } from "@/components/calls/call-bar";
import { UnreadTitleManager } from "@/components/notifications/unread-title-manager";
import { ConnectionBanner } from "@/components/shell/connection-banner";
import { WorkspaceStatusBanner } from "@/components/registration/status-banner";
import { SoftphoneProvider } from "@/lib/softphone/provider";
import { useT } from "@/i18n/provider";
import type { MessageKey } from "@/i18n/provider";
import { useCompany } from "@/lib/api/companies";
import { formatAbsoluteDateTime } from "@/lib/format/time";
import { DocumentTitleProvider } from "@/lib/push/document-title";
import { cn } from "@/lib/utils";

import { TaskDrawerHost } from "@/components/tasks/task-drawer-host";

import { NewTaskDialog } from "@/components/tasks/new-task";
import { CommandPalette } from "./command-palette";
import { MobileTabBar } from "./mobile-tab-bar";
import { Sidebar } from "./sidebar";
import { TryBanner } from "./try-sample";
import { WindowDropGuard } from "./window-drop-guard";

const SIDEBAR_PREF_KEY = "loonext:sidebar-collapsed";
const PAGE_NAMES: Record<string, MessageKey> = {
  "/inbox": "shell.navInbox",
  "/inbox/scheduled": "tasks.scheduledTitle",
  "/scheduled": "tasks.scheduledTitle",
  "/contacts": "shell.navContacts",
  "/tasks": "shell.navTasks",
  "/tasks/planner": "shell.navPlanner",
  "/lou": "shell.navLou",
  "/calls": "shell.navCalls",
  "/settings": "shell.navSettings",
  "/trash": "trash.title",
};

function readSidebarCollapsed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SIDEBAR_PREF_KEY) === "true";
  } catch {
    return false;
  }
}

/**
 * The PORTAL-UX app frame (§1): the calm LEFT SIDEBAR is the sole desktop shell
 * (issue #8 — the top bar was retired; search, notifications, account, and the
 * collapse toggle now live in the sidebar's footer user-bar). A fixed
 * full-viewport-height row (`h-svh overflow-hidden`) so the browser page never
 * scrolls — the sidebar is pinned and the inner panes/documents scroll.
 *
 * - Sidebar (232px expanded / 56px icon rail, lg+): workspace tile, search,
 *   FOCUS nav, footer user-bar. The collapse choice is persisted per browser.
 *   Hidden <1000px, where the labeled bottom tab bar owns primary nav.
 * - WorkspaceStatusBanner: ambient not-ready strip, app-wide above the content.
 * - Content region (`main`): the destination fills it — the inbox is the fixed
 *   3-pane frame; the calm surfaces (for-you, tasks, contacts, settings,
 *   templates) scroll as documents. `main` is the flex track, not a scroller.
 * - Compose is the app-wide FAB (all breakpoints).
 *
 * The ground is flat calm paper (app-ground; no wash).
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const t = useT();
  const pathname = usePathname();
  const pageName = PAGE_NAMES[pathname] ?? PAGE_NAMES[`/${pathname.split("/")[1]}`];
  const fixedFrame =
    pathname === "/inbox" ||
    (pathname.startsWith("/inbox/") &&
      pathname !== "/inbox/scheduled" &&
      !pathname.startsWith("/inbox/scheduled/"));

  // Read before the first paint: the shell renders only on the client, under CompanyProvider.
  const [collapsed, setCollapsed] = useState(readSidebarCollapsed);

  const toggleSidebar = useCallback(() => {
    setCollapsed((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(SIDEBAR_PREF_KEY, String(next));
      } catch {
        /* private mode / storage off — the toggle still works this session. */
      }
      return next;
    });
  }, []);

  return (
    <SoftphoneProvider>
      <div className="flex h-svh overflow-hidden app-ground">
        {/* Skip-to-content: the first tab stop, so keyboard users can jump past
          the whole sidebar to the page. `focus:fixed` escapes the overflow-
          hidden shell so the link is visible when focused. */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-app-paper focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-app-ink focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-ring"
        >
          {t("shell.skipToContent")}
        </a>
        {/* Full-height sidebar on the left is the whole desktop shell; the content
          column (status banner + destination) fills the rest. */}
        <Sidebar collapsed={collapsed} onToggleSidebar={toggleSidebar} />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <TryBanner />
          <CallBar />
          {/* #100: no mobile top header — the bottom tab bar's avatar sheet now
            carries the workspace switcher, the copyable number(s), the
            notifications feed, theme, Settings, and Sign out. Content starts at
            the very top on every mobile route. */}
          {/* Ambient workspace status (number provisioning / registration / billing).
            Mounted app-wide so a not-ready workspace is obvious on every page;
            renders null when there's nothing to say. */}
          {/* #299: above the workspace strip on purpose. Being offline
            explains why the strip below it may itself be stale, so it has to be
            read first; and it renders null the rest of the time, so the
            ordering costs nothing on an ordinary day. */}
          <ConnectionBanner />
          <WorkspaceStatusBanner />
          <TwoFactorDeadlineBanner />
          <main
            id="main-content"
            tabIndex={-1}
            className={cn(
              // #714: `relative` makes main the box absolute descendants
              // (sr-only labels among them) are placed in. Without it they
              // were placed in the document and made it scroll too.
              "relative flex min-h-0 min-w-0 flex-1 flex-col pb-[calc(3.5rem+env(safe-area-inset-bottom))] outline-none lg:pb-0",
              // Modal scroll locking on the body also needs to reach this inner scroller.
              fixedFrame ? "overflow-hidden" : "overflow-y-auto in-[body[data-scroll-locked]]:overflow-y-hidden",
            )}
          >
            <DocumentTitleProvider baseName={pageName ? t(pageName) : undefined}>
              {children}
              <UnreadTitleManager />
            </DocumentTitleProvider>
          </main>
        </div>
        <MobileTabBar />
        <CommandPalette />
        <NewTaskDialog />
        {/* TASKS-V2 D-A: the URL-driven (`?task=`) task detail drawer, openable
          from the /tasks views, the checklist, and thread task-event lines. */}
        <TaskDrawerHost />
        {/* D28: cancel the browser's navigate-to-file on drops that miss a
          dropzone, so a stray drop never blows away an unsent draft. */}
        <WindowDropGuard />
      </div>
    </SoftphoneProvider>
  );
}

function TwoFactorDeadlineBanner() {
  const t = useT();
  const { data } = useCompany();
  const setup = data?.mfa_setup;
  if (!data || !setup?.grace_until || setup.enrolled) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b bg-muted px-4 py-2 text-sm text-foreground">
      <span>
        {t("shell.mfaSetupDeadline", {
          when: formatAbsoluteDateTime(setup.grace_until, data.timezone, t.locale),
        })}
      </span>
      <Link href="/settings/account#two-factor" className="font-medium underline underline-offset-4">
        {t("shell.mfaSetupAction")}
      </Link>
    </div>
  );
}
