"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { useT } from "@/i18n/provider";
import { cn } from "@/lib/utils";

import { PhoneLineMenu } from "./phone-line";

const SCHEDULED_HREF = "/inbox/scheduled";

const TABS = [
  { href: "/inbox", label: "shell.navInboxTab" },
  { href: "/calls", label: "shell.navCalls" },
  { href: SCHEDULED_HREF, label: "shell.navScheduled" },
] as const;

function currentTab(pathname: string) {
  if (pathname === SCHEDULED_HREF) return SCHEDULED_HREF;
  return pathname.startsWith("/calls") ? "/calls" : "/inbox";
}

/**
 * One row above the inbox, calls and scheduled pages on a phone, standing in
 * for the sidebar. It stays one row so the first conversation is not pushed
 * down the screen; the line menu gives up its room before a tab does.
 */
export function ConversationsNavigation() {
  const t = useT();
  const current = currentTab(usePathname());

  return (
    <nav
      aria-label={t("shell.navInbox")}
      className="flex shrink-0 items-center justify-between gap-1 border-b border-app-line px-4 py-2 lg:hidden"
    >
      {/* No shrinking: part of a pixel already cuts a label. */}
      <div className="flex max-w-[calc(100%-3rem)] shrink-0 gap-0.5">
        {TABS.map(({ href, label }) => (
          <Link
            key={href}
            href={href}
            aria-current={href === current ? "page" : undefined}
            className={cn(
              "tap-target flex h-9 min-w-0 items-center rounded-md px-1.5 text-[13px] min-[375px]:px-2 font-medium",
              href === current
                ? "bg-primary text-primary-foreground"
                : "text-app-muted hover:bg-app-line-soft",
            )}
          >
            <span className="truncate">{t(label)}</span>
          </Link>
        ))}
      </div>
      <PhoneLineMenu />
    </nav>
  );
}
