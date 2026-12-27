import { ChevronDown, Lock } from "lucide-react";

import { avatarInitials } from "@loonext/shared";

import type { MarketingLocale } from "@/i18n/marketing/footer";
import { sharedInboxCopy } from "@/i18n/marketing/shared-inbox";
import type { SharedInboxCopy } from "@/i18n/marketing/shared-inbox";
import { cn } from "@/lib/utils";

export interface InboxRow {
  name: string;
  snippet: string;
  time: string;
  isUnread?: boolean;
  isNote?: boolean;
  chip?: string;
  /** Who has it. */
  member?: { initials: string; tone: string };
}

const DALE = { initials: "DK", tone: "app-assignee-slate" };
const PRIYA = { initials: "PR", tone: "app-assignee-plum" };
const MARCUS = { initials: "MO", tone: "app-assignee-ochre" };

const inboxRows = (copy: SharedInboxCopy): InboxRow[] => [
  { name: "Marcus T", snippet: copy.listDrainSnippet, time: "2m", isUnread: true },
  { name: "Karen M", snippet: copy.listKarenSnippet, time: "18m", chip: copy.listScheduled, member: DALE },
  { name: copy.listNguyen, snippet: copy.listQuoteSnippet, time: "1h", chip: copy.listQuoteSent, member: PRIYA },
  { name: copy.listHenderson, snippet: copy.listGateSnippet, time: "3h", isNote: true, member: MARCUS },
  { name: "Rivera, D.", snippet: copy.listDoneSnippet, time: copy.listTuesday, member: DALE },
];

/** The app's inbox: each conversation, what was said last, and who has it. */
export function InboxListVisual({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = sharedInboxCopy(locale);
  return <InboxRows heading={copy.listOpen} rows={inboxRows(copy)} />;
}

export function InboxRows({ heading, rows }: { heading: string; rows: readonly InboxRow[] }) {
  return (
    <div className="p-2 sm:p-3">
      <p className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-app-ink">
        {heading}
        <ChevronDown className="size-4 text-app-muted" strokeWidth={1.75} aria-hidden />
      </p>
      <ul>
        {rows.map((row) => (
          <li key={row.name} className="flex items-start gap-3 px-3 py-2.5">
            <span
              aria-hidden
              className="grid size-10 shrink-0 place-items-center rounded-xl bg-app-tint text-[13px] font-semibold text-app-olive-deep"
            >
              {avatarInitials(row.name)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex items-baseline justify-between gap-2">
                <span className={cn("truncate text-sm text-app-ink", row.isUnread ? "font-semibold" : "font-medium")}>
                  {row.name}
                </span>
                <span className="flex shrink-0 items-center gap-1.5 text-xs tabular-nums text-app-muted">
                  {row.isUnread && <span className="size-1.5 rounded-full bg-primary" aria-hidden />}
                  {row.time}
                </span>
              </p>
              <p className="mt-0.5 flex items-center gap-1 text-[13px] leading-snug text-app-muted">
                {row.isNote && <Lock className="size-3 shrink-0 text-app-amber" strokeWidth={1.75} aria-hidden />}
                <span className="truncate">{row.snippet}</span>
              </p>
              {row.member && (
                <p className="mt-1.5 flex items-center gap-1" aria-hidden>
                  {row.chip && (
                    <span className="rounded-full bg-app-line-soft px-2 py-0.5 text-[11px] font-medium leading-tight text-app-muted">
                      {row.chip}
                    </span>
                  )}
                  <span
                    className={cn(
                      "grid size-[18px] place-items-center rounded-full text-[9px] font-medium",
                      row.member.tone,
                    )}
                  >
                    {row.member.initials}
                  </span>
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
