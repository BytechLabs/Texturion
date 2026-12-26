"use client";

import { usePathname } from "next/navigation";

import { WorkspaceStatusBanner } from "@/components/registration/status-banner";
import { SETTINGS_SECTIONS, SettingsNav } from "@/components/settings/settings-nav";
import {
  SettingsAnchorFocus,
  SettingsSearchPanel,
} from "@/components/settings/settings-search";
import { VersionFooter } from "@/components/settings/version-footer";
import { useT } from "@/i18n/provider";
import { useDocumentTitle } from "@/lib/push/document-title";
import { cn } from "@/lib/utils";
import { PageFrame } from "@/components/ui/page-frame";
import { PageHeader } from "@/components/ui/page-header";

/**
 * Left-nav settings shell (G8) — the client body of the settings layout (it
 * owns `usePathname`, so it can't live in the server layout that sets the
 * section's metadata title). Desktop (≥1024px): persistent nav + detail.
 * Mobile/tablet: the /settings index is the stacked section list; detail pages
 * take the full width with their own back link (SettingsPage).
 */
export function SettingsShell({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const t = useT();
  const pathname = usePathname();
  const atIndex = pathname === "/settings";
  const section = SETTINGS_SECTIONS.find(({ href, slug }) => (href ?? `/settings/${slug}`) === pathname);
  useDocumentTitle(t(section?.label ?? "shell.navSettings"));

  return (
    <PageFrame className="flex gap-8 lg:gap-10">
      <aside
        aria-label={t("settingsMore.settingsHeading")}
        className={cn(
          "w-full shrink-0 lg:block lg:w-52",
          atIndex ? "block" : "hidden",
        )}
      >
        <PageHeader className="mb-4 px-1 lg:mb-5" title={t("settingsMore.settingsHeading")} />
        {/* #719: the search field, and its results in place of the groups. */}
        <SettingsSearchPanel>
          {/* Desktop link list */}
          <div className="hidden lg:block">
            <SettingsNav />
          </div>
          {/* Mobile stacked list (only rendered at the index) */}
          {atIndex && (
            <div className="lg:hidden">
              <SettingsNav asList />
            </div>
          )}
        </SettingsSearchPanel>
        {/* What you are actually running, for when something needs reporting.
            Sits under the desktop nav, and under the mobile index list so it
            never floats mid-screen on a sub-page. */}
        <VersionFooter className="mt-6 px-3 hidden lg:block" />
        {atIndex && <VersionFooter className="mt-6 px-3 lg:hidden" />}
      </aside>
      <div className={cn("min-w-0 flex-1", atIndex ? "hidden lg:block" : "block")}>
        <WorkspaceStatusBanner isInSettings />
        {children}
      </div>
      <SettingsAnchorFocus />
    </PageFrame>
  );
}
