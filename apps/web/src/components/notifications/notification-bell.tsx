"use client";

import { LoadError } from "@/components/ui/load-error";
import { ListSkeleton } from "@/components/ui/list-skeleton";
import { CountPill } from "@/components/ui/count-pill";
import {
  AtSign,
  Bell,
  ListChecks,
  MessageSquareText,
  PhoneMissed,
  UserRoundPlus,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import {
  useMarkAllNotificationsRead,
  useMarkNotificationsRead,
  useNotificationsFeed,
  useNotificationsUnreadCount,
} from "@/lib/api/notifications";
import { flattenPages } from "@/lib/api/pagination";
import { browserTimezone } from "@/lib/format/time";
import { threadHref } from "@/lib/inbox/thread-href";
import { groupNotifications } from "@/lib/notifications/group-messages";
import type { NotificationRow } from "@/lib/notifications/group-messages";
import { usePushSubscription } from "@/lib/push/use-push-subscription";
import type { NotificationItem, NotificationType } from "@/lib/api/types";
import { contactDisplayName } from "@/lib/format/phone";
import { isAlertsPaused, NotificationPauseNotice } from "./pause-notice";
import { Timestamp } from "@/components/ui/timestamp";
import { useForYouNotificationsRealtime } from "@/lib/realtime/for-you-notifications";
import { cn } from "@/lib/utils";

/** Count above this renders as `9+` (matches the rail/tab numeral cap, §1.3). */
function badgeCount(count: number): string {
  return count > 9 ? "9+" : `${count}`;
}

const TYPE_ICON: Record<NotificationType, typeof MessageSquareText> = {
  inbound_message: MessageSquareText,
  assigned: UserRoundPlus,
  task_assigned: ListChecks,
  missed_call: PhoneMissed,
  mention: AtSign,
  webhook_disabled: Bell,
};

/** What happened, in one line. */
function describe({ item, count }: NotificationRow, t: Translate): string {
  const name = contactDisplayName(item.contact);
  switch (item.type) {
    case "inbound_message": {
      return count > 1
        ? t("misc.newMessagesMany", { count, name })
        : t("misc.notifInboundMessage", { name });
    }
    case "assigned": {
      return t("misc.notifAssigned", { name });
    }
    case "task_assigned": {
      return t("misc.notifTaskAssigned", { name });
    }
    case "missed_call": {
      return t("misc.notifMissedCall", { name });
    }
    case "webhook_disabled": {
      return t("misc.notifWebhookDisabled");
    }
    case "mention": {
      // The thread is the customer's; what changed is that someone needs THIS
      // reader specifically.
      return t("misc.notifMention", { name });
    }
    default: {
      return name;
    }
  }
}

function deepLink(item: NotificationItem): string | null {
  if (item.type === "webhook_disabled") return "/settings/webhooks";
  if (item.type === "task_assigned" && item.task_id) {
    return `/tasks?task=${item.task_id}`;
  }
  return item.conversation_id
    ? threadHref(item.conversation_id, { messageId: item.message_id })
    : null;
}

function FeedRow({
  row,
  onSelect,
}: {
  row: NotificationRow;
  onSelect: (row: NotificationRow) => void;
}) {
  const t = useT();
  const { item } = row;
  const Icon = TYPE_ICON[item.type] ?? Bell;
  const unread = row.unread.length > 0;
  const what = describe(row, t);

  const body = (
    <>
      <span
        aria-hidden
        className={cn(
          "mt-[7px] size-1.5 shrink-0 rounded-full",
          unread ? "bg-primary" : "bg-transparent",
        )}
      />
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden />
      <span className="min-w-0 flex-1">
        <span
          title={what}
          className={cn(
            "line-clamp-2 text-sm break-words",
            unread ? "font-medium text-foreground" : "text-muted-foreground",
          )}
        >
          {what}
        </span>
        <Timestamp at={item.created_at} style="short" className="text-xs text-muted-foreground" />
      </span>
    </>
  );
  const shape = "flex w-full items-start gap-3 px-4 py-2.5 text-left";

  // A notification without a destination remains readable outside a button.
  if (!deepLink(item)) return <div className={shape}>{body}</div>;

  return (
    <button
      type="button"
      onClick={() => onSelect(row)}
      className={cn(
        shape,
        "transition-colors duration-150 ease-out hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
      )}
    >
      {body}
    </button>
  );
}

/**
 * The offer to turn on browser notifications, made where someone is already
 * looking for them.
 *
 * The permission prompt can only follow a deliberate tap (G8), and it lived
 * solely on the notifications settings page, which almost nobody opens. Until
 * it is granted, an alert reaches a member only while the app is open in front
 * of them, which is the case where they needed no alert. Opening this list is
 * the moment that gap is felt.
 */
function PushOffer() {
  const t = useT();
  const push = usePushSubscription();

  // Blocked is the browser's to undo. Settings, Notifications says where.
  if (push.phase !== "idle") return null;
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2">
      <p className="text-xs text-muted-foreground">{t("misc.pushOfferInFeed")}</p>
      <Button size="xs" variant="outline" onClick={() => void push.subscribe()}>
        {t("misc.turnOn")}
      </Button>
    </div>
  );
}

/** Reads everything. It keeps its space when nothing is unread, so nothing beside it moves. */
export function MarkAllRead({ className }: { className?: string }) {
  const t = useT();
  const count = useNotificationsUnreadCount().data?.count ?? 0;
  const markAllRead = useMarkAllNotificationsRead();
  return (
    <Button
      variant="ghost"
      size="xs"
      disabled={markAllRead.isPending}
      onClick={() => markAllRead.mutate()}
      className={cn("text-muted-foreground", count === 0 && "invisible", className)}
    >
      {t("misc.markAllRead")}
    </Button>
  );
}

/**
 * The list itself, shared by the bell (desktop) and the account sheet on a phone
 * (#100). `active` holds the read back while the host is closed.
 */
export function NotificationFeed({
  active,
  isInline = false,
  onNavigate,
}: {
  active: boolean;
  /** Inside a page that scrolls and whose own row has the title and "Mark all read". */
  isInline?: boolean;
  onNavigate: () => void;
}) {
  const t = useT();
  const router = useRouter();
  const unread = useNotificationsUnreadCount();
  const feed = useNotificationsFeed(active);
  const markRead = useMarkNotificationsRead();

  const pause = unread.data?.alert_pause;
  const rows = useMemo(
    () => groupNotifications(flattenPages(feed.data), browserTimezone() ?? "UTC"),
    [feed.data],
  );

  const onSelect = (row: NotificationRow) => {
    // Opening a row marks what it stands for read. Everything else, newer and
    // older, keeps its dot.
    if (row.unread.length > 0) markRead.mutate(row.unread);
    onNavigate();
    const href = deepLink(row.item);
    if (href) {
      router.push(href);
    }
  };

  let notifications;
  if (feed.isPending) {
    notifications = <ListSkeleton rows={5} lines={2} className="space-y-6 px-4 py-4" />;
  } else if (feed.isError) {
    notifications = (
      <LoadError
        variant="fill"
        message={t("misc.notifLoadFailed")}
        onRetry={() => void feed.refetch()}
        className="py-10"
      />
    );
  } else if (rows.length === 0) {
    notifications = (
      <div className="px-6 py-10 text-center">
        <p className="text-sm text-muted-foreground">
          {t("misc.notifAllCaughtUp")}
        </p>
      </div>
    );
  } else {
    notifications = (
      <>
        <ul className="divide-y divide-border-subtle">
          {rows.map((row) => (
            <li key={row.item.id}>
              <FeedRow row={row} onSelect={onSelect} />
            </li>
          ))}
        </ul>
        {feed.hasNextPage && (
          <div className="p-2">
            <Button
              variant="ghost"
              size="sm"
              className="w-full text-muted-foreground"
              disabled={feed.isFetchingNextPage}
              onClick={() => void feed.fetchNextPage()}
            >
              {feed.isFetchingNextPage
                ? t("misc.notifLoadingMore")
                : t("misc.notifShowOlder")}
            </Button>
          </div>
        )}
      </>
    );
    if (!isInline) {
      notifications = (
        <ScrollArea className="max-h-[min(24rem,60vh)]">{notifications}</ScrollArea>
      );
    }
  }

  return (
    <>
      {!isInline && (
        <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
          <span className="text-sm font-medium text-foreground">{t("misc.notifications")}</span>
          <MarkAllRead />
        </div>
      )}

      {isAlertsPaused(pause) ? <NotificationPauseNotice pause={pause} /> : <PushOffer />}

      {notifications}
    </>
  );
}

/**
 * D24: the bell and its list. Pressing a row marks what it stands for read; the
 * rest is read only by "Mark all read". Opening or closing the list marks nothing.
 */
export function NotificationBell({
  appVariant = false,
  tooltip = false,
}: {
  /**
   * APP-SHELL-REDESIGN top-bar styling: render the trigger as the mockup
   * .icon-btn (bordered white square with a soft petrol shadow + the has-dot
   * unread indicator) instead of the ghost header button. Behavior is identical.
   */
  appVariant?: boolean;
  tooltip?: boolean;
} = {}) {
  const t = useT();
  const [open, setOpen] = useState(false);

  // Keep the badge + feed live off the shared realtime signal (no 2nd channel).
  useForYouNotificationsRealtime();

  const unread = useNotificationsUnreadCount();

  const count = unread.data?.count ?? 0;
  const label = count > 0 ? t("misc.notificationsUnreadAria", { count }) : t("misc.notifications");

  // Opening and dismissing the popover changes nothing. Marking read is
  // something you do — tap an item, or the explicit Mark all read — because a
  // glance here used to clear the badge on the user's phone too.
  const onOpenChange = (next: boolean) => setOpen(next);

  const trigger = (
    <PopoverTrigger asChild>
      {appVariant ? (
        <button
          type="button"
          aria-label={label}
          className="relative grid size-[38px] place-items-center rounded-app-ctrl border border-app-line bg-app-paper text-app-ink shadow-[0_1px_1px_rgba(20,32,30,0.03)] transition-[border-color,background,box-shadow] duration-150 ease-out hover:border-app-tint-line hover:bg-app-hover hover:app-shadow-row focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Bell className="size-5" strokeWidth={1.75} aria-hidden />
          {count > 0 && (
            <span
              aria-hidden
              className="absolute right-[9px] top-2 size-[7px] rounded-full border-2 border-app-paper bg-primary"
            />
          )}
        </button>
      ) : (
        <Button variant="ghost" size="icon-sm" className="relative" aria-label={label}>
          <Bell className="size-5" strokeWidth={1.75} aria-hidden />
          {count > 0 && (
            <CountPill tone="primary" size="sm" aria-hidden className="absolute -right-0.5 -top-0.5">
              {badgeCount(count)}
            </CountPill>
          )}
        </Button>
      )}
    </PopoverTrigger>
  );

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      {tooltip ? (
        <Tooltip>
          <TooltipTrigger asChild>{trigger}</TooltipTrigger>
          <TooltipContent side="right">{label}</TooltipContent>
        </Tooltip>
      ) : trigger}
      <PopoverContent
        align="end"
        sideOffset={8}
        className="w-[min(22rem,calc(100vw-1.5rem))] overflow-hidden p-0"
      >
        <NotificationFeed active={open} onNavigate={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}
