/**
 * A trade's saved replies in the app's own picker, open above the message box.
 * The real one needs the workspace's templates, so this draws it, with app
 * colours only. The words wrap in full, because they are what the page is
 * showing. Nothing in it can be pressed.
 */

import type { MarketingLocale } from "@/i18n/marketing/footer";
import { keepMarks } from "@/i18n/marketing/public-page";
import { tradesCopy } from "@/i18n/marketing/trades";
import { CornerDownLeft, Search } from "lucide-react";

import { cn } from "@/lib/utils";

export interface SavedReply {
  /** Template name, e.g. "On my way". */
  name: string;
  /** The full, copy-ready message body. */
  text: string;
}

export function SavedRepliesPicker({
  replies,
  className,
  locale = "en",
}: {
  replies: SavedReply[];
  locale?: MarketingLocale;
  className?: string;
}) {
  const copy = tradesCopy(locale);
  return (
    <div className={cn("font-sans bg-background p-4 text-foreground", className)}>
      {/* The picker popover, open above the composer (the app anchors it to
          the composer pill and opens it from "/"). */}
      <div className="overflow-hidden rounded-app-card border border-app-line bg-popover shadow-[var(--app-sh-float)]">
        <div className="flex items-center gap-2 border-b border-app-line px-3 py-2.5">
          <Search
            className="size-4 shrink-0 text-app-muted"
            strokeWidth={1.75}
            aria-hidden
          />
          <span className="text-[14px] text-muted-foreground">
            {copy.pickerSearch}
          </span>
        </div>
        <div className="p-1.5">
          <p className="px-2 py-1.5 text-[12px] font-medium text-muted-foreground">
            {copy.pickerHeading}
          </p>
          <ul className="flex flex-col gap-0.5">
            {keepMarks(replies).map((reply, i) => (
              <li
                key={reply.name}
                className={cn(
                  "flex flex-col gap-0.5 rounded-app-ctrl px-2 py-1.5",
                  i === 0 && "bg-accent text-accent-foreground",
                )}
              >
                <span className="text-sm font-medium text-app-ink">
                  {reply.name}
                </span>
                <span className="text-xs leading-relaxed text-muted-foreground">
                  {reply.text}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* The composer card with "/" typed: exactly how the picker opens. */}
      <div className="mt-2 flex items-end gap-1 rounded-app-card border border-app-olive bg-app-paper px-2 py-1.5 ring-[3px] ring-app-tint">
        <span className="min-h-9 flex-1 px-2 py-2 text-[15px] leading-6 text-app-ink">
          /
          <span
            className="ml-0.5 inline-block h-4 w-px bg-primary align-middle"
            aria-hidden
          />
        </span>
        <span className="mb-0.5 inline-flex h-8 items-center gap-1.5 rounded-app-ctrl bg-primary px-3 text-[13px] font-semibold">
          {copy.pickerSend}
          <CornerDownLeft className="size-3.5" strokeWidth={2} aria-hidden />
        </span>
      </div>
    </div>
  );
}
