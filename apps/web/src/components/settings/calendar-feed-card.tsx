"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import {
  useCalendarFeed,
  useCreateCalendarFeed,
  useRevokeCalendarFeed,
} from "@/lib/api/calendar";
import { calendarAddLinks } from "@/lib/calendar/calendar-links";
import { checkFeedLink } from "@/lib/calendar/check-feed-link";
import type { FeedLinkCheck } from "@/lib/calendar/check-feed-link";
import { formatTimestamp } from "@/lib/format/time";

/** Your tasks as a calendar other apps can follow (#245). */
export function CalendarFeedCard() {
  const t = useT();
  const status = useCalendarFeed();
  const create = useCreateCalendarFeed();
  const revoke = useRevokeCalendarFeed();
  /** The server keeps only a hash, so this is the one time the link can be shown. */
  const [url, setUrl] = useState<string | null>(null);
  const [asking, setAsking] = useState<"rotate" | "revoke" | null>(null);

  const onError = () => toast.error(t("calendarFeed.failed"));

  function createLink() {
    create.mutate(undefined, {
      onSuccess: (feed) => {
        setAsking(null);
        setUrl(feed.url);
      },
      onError,
    });
  }

  if (url) return <NewCalendarLink url={url} />;
  if (status.isLoading) return <Skeleton className="h-9 w-48" />;
  if (status.isError) {
    return <LoadError variant="inline" onRetry={() => void status.refetch()} />;
  }
  if (!status.data?.active) {
    return (
      <Button variant="outline" disabled={create.isPending} onClick={createLink}>
        {t("calendarFeed.create")}
      </Button>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {status.data.last_read_at
          ? t("calendarFeed.lastRead", {
              when: formatTimestamp(status.data.last_read_at, { style: "long", t }),
            })
          : t("calendarFeed.neverRead")}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => setAsking("rotate")}>
          {t("calendarFeed.rotate")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="text-destructive hover:text-destructive"
          onClick={() => setAsking("revoke")}
        >
          {t("calendarFeed.revoke")}
        </Button>
      </div>

      <ConfirmDialog
        open={asking === "rotate"}
        onOpenChange={(open) => setAsking(open ? "rotate" : null)}
        tone="default"
        title={t("calendarFeed.rotateTitle")}
        description={t("calendarFeed.rotateBody")}
        confirmLabel={t("calendarFeed.rotate")}
        pending={create.isPending}
        onConfirm={createLink}
      />
      <ConfirmDialog
        open={asking === "revoke"}
        onOpenChange={(open) => setAsking(open ? "revoke" : null)}
        title={t("calendarFeed.revokeTitle")}
        description={t("calendarFeed.revokeBody")}
        confirmLabel={t("calendarFeed.revoke")}
        pending={revoke.isPending}
        onConfirm={() =>
          revoke.mutate(undefined, { onSuccess: () => setAsking(null), onError })
        }
      />
    </div>
  );
}

function NewCalendarLink({ url }: { url: string }) {
  const t = useT();
  const id = useId();
  const linkField = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  const { google, apple } = calendarAddLinks(url, navigator.userAgent);
  const CopyIcon = copied ? Check : Copy;

  // The button that made the link is gone, so the focus goes to what replaced it.
  useEffect(() => linkField.current?.select(), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // The browser refused: the link is still there to copy by hand.
      linkField.current?.select();
    }
  }

  return (
    <div className="space-y-4">
      {(google || apple) && (
        <div className="flex flex-wrap gap-2">
          {google && (
            <Button asChild>
              <a href={google} target="_blank" rel="noopener noreferrer">
                {t("calendarFeed.addToGoogle")}
              </a>
            </Button>
          )}
          {apple && (
            <Button asChild variant={google ? "outline" : "default"}>
              <a href={apple}>{t("calendarFeed.addToApple")}</a>
            </Button>
          )}
        </div>
      )}
      <div className="space-y-2">
        <Label htmlFor={id}>{t("calendarFeed.linkLabel")}</Label>
        <div className="flex flex-wrap gap-2">
          <Input ref={linkField} id={id} className="min-w-0 flex-1 basis-56" value={url} readOnly />
          <Button variant="outline" onClick={() => { void copy(); }}>
            <CopyIcon className="size-4" aria-hidden />
            {copied ? t("calendarFeed.copied") : t("calendarFeed.copy")}
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">{t("calendarFeed.linkPrivate")}</p>
        <LinkTrouble url={url} />
      </div>
    </div>
  );
}

/** Fetches the new link once and speaks up only when it doesn't answer (#744). */
function LinkTrouble({ url }: { url: string }) {
  const t = useT();
  const [check, setCheck] = useState<FeedLinkCheck | null>(null);
  const [run, setRun] = useState(0);

  useEffect(() => {
    let current = true;
    void checkFeedLink(url).then((answer) => {
      if (current) setCheck(answer);
    });
    return () => {
      current = false;
    };
  // oxlint-disable-next-line react/exhaustive-effect-dependencies -- a new run checks the same link again.
  }, [url, run]);

  if (check === null || check.state === "working") return null;
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
      <p className="text-destructive">
        {check.state === "error"
          ? t("calendarFeed.linkBroken", { status: String(check.status) })
          : t("calendarFeed.linkUnreachable")}
      </p>
      <Button variant="outline" size="sm" onClick={() => setRun((count) => count + 1)}>
        {t("calendarFeed.linkCheckAgain")}
      </Button>
    </div>
  );
}
