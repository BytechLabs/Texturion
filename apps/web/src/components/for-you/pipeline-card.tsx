"use client";

/**
 * #354, D262 — how many of the quotes were won.
 *
 * It opens on whose they were (D381): first what somebody may still do
 * something about, then the lost ones with the reason the customer gave, then
 * the won ones. From five answers on the rate stands above them, with the 30
 * days before. How many quotes have no answer is "Quotes to follow up", and
 * isn't said again here.
 */
import type { DecidedQuote } from "@loonext/shared";

import { firstMenuRows, MenuRow } from "@/components/for-you/menu-row";
import { ShowAll } from "@/components/for-you/row";
import { Section, useLeftAs } from "@/components/for-you/section";
import { priceRange } from "@/components/thread/quote-prices";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { usePipelineReport } from "@/lib/api/reports";
import { contactDisplayName, formatPhone } from "@/lib/format/phone";

/**
 * #540 — may this card print the win rate? Below five decided quotes the server
 * says nothing about it, because a rate off two quotes is noise presented as an
 * achievement. Reading `insight` keeps that one rule on the server.
 */
export function showsRate(rate: number | null, insight: string | null): boolean {
  return rate !== null && insight !== null;
}

/** The rate of the 30 days before, or null when it is unknown or the same. */
export function rateBefore(rate: number | null, previous: number | null): number | null {
  return rate === null || previous === rate ? null : previous;
}

export function PipelineCard() {
  const t = useT();
  const report = usePipelineReport(30);

  if (!report.data) return null;
  const { current, win_rate: rate, previous_win_rate: previous, insight, insight_key: key, insight_vars: vars } = report.data;

  // Nothing quoted is nothing to say. "0%" would be untrue and discouraging.
  if (current.quoted === 0) return null;

  // #228: the key first. `insight` is English the server composed, for a page
  // older than the key.
  const said = key ? t(key, vars ?? {}) : insight;
  const before = rateBefore(rate, previous);
  // A quote sent from here is in "Quotes to follow up", with what can be done
  // about it. This is for the customers somebody only marked as quoted.
  const marked = (current.open_items ?? []).filter((item) => item.id === item.conversation_id);
  const decided = current.decided ?? [];
  const lists: { title: string; rows: Listed[] }[] = [
    { title: t("inbox.pipelineChase"), rows: marked.map((item) => ({ id: item.id, name: markedName(item.label, t) })) },
    { title: t("inbox.pipelineLost"), rows: decided.filter(({ outcome }) => outcome === "lost").map((quote) => listed(quote, t)) },
    { title: t("inbox.pipelineWon"), rows: decided.filter(({ outcome }) => outcome === "won").map((quote) => listed(quote, t)) },
  ].filter(({ rows }) => rows.length > 0);

  return (
    <Section
      label={t("inbox.pipelineTitle")}
      figure={said ? undefined : t("inbox.pipelineWonOf", { won: current.won, quoted: current.quoted })}
      glance={showsRate(rate, insight) ? `${rate}%` : undefined}
      action={said ? <span className="text-[11px] font-normal">{t("inbox.pipelineWindow")}</span> : undefined}
      opens={Boolean(said) || lists.length > 0}
    >
      {said && (
        <div className="p-4">
          <p className="text-[15px] font-medium text-app-ink">{said}</p>
          {before !== null && <p className="mt-0.5 text-sm text-app-muted">{t("inbox.pipelineBefore", { rate: before })}</p>}
        </div>
      )}
      {lists.map((list) => <List key={list.title} {...list} />)}
    </Section>
  );
}

interface Listed {
  /** Their conversation. */
  id: string;
  name: string;
  amount?: string;
  /** What it was for. */
  detail?: string | null;
  /** Why it was lost, which stands in for what it was for. */
  reason?: string | null;
}

/** The report has one field for the name somebody gave them or, without one, their number. */
function markedName(label: string | null, t: Translate): string {
  return label?.startsWith("+") ? formatPhone(label) : label ?? contactDisplayName(null, t);
}

function listed(quote: DecidedQuote, t: Translate): Listed {
  const { conversation_id: id, contact, amount_cents: cents, highest_cents: highest, currency, description, decline_reason: reason } = quote;
  return {
    id,
    name: contactDisplayName(contact, t),
    amount: cents === null ? undefined : priceRange(cents, highest, currency, t),
    detail: description,
    reason,
  };
}

function List({ title, rows }: { title: string; rows: Listed[] }) {
  const [showAll, setShowAll] = useLeftAs(`quotes ${title}`, false);
  const shown = showAll ? rows : firstMenuRows(rows);
  return (
    <div>
      <p className="px-4 pb-1 pt-3 text-[13px] font-medium text-app-muted">{title}</p>
      <div className="divide-y divide-app-line">
        {shown.map((row) => (
          <MenuRow
            key={row.id}
            conversationId={row.id}
            title={row.name}
            amount={row.amount}
            detail={row.reason ?? row.detail}
            wraps={Boolean(row.reason)}
            actions={[]}
            busy={false}
          />
        ))}
        {shown.length < rows.length && <ShowAll count={rows.length} onShow={() => setShowAll(true)} />}
      </div>
    </div>
  );
}
