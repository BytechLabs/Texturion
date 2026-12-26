"use client";

/**
 * #354, D247 — how many of the quotes were won.
 *
 * The line says it all until five quotes have been answered. From then on it
 * opens on the rate, and the 30 days before. Customers somebody only marked as
 * quoted are listed too, because no other list has them. How many quotes have no
 * answer is "Quotes with no answer", and isn't said again here.
 */
import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { Section } from "@/components/for-you/section";
import { useT } from "@/i18n/provider";
import { usePipelineReport } from "@/lib/api/reports";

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
  // A quote sent from here is in "Quotes with no answer", with what can be done
  // about it. This is for the customers somebody only marked as quoted.
  const marked = (current.open_items ?? []).filter((item) => item.id === item.conversation_id);

  return (
    <Section
      label={t("inbox.pipelineTitle")}
      figure={said ? undefined : t("inbox.pipelineWonOf", { won: current.won, quoted: current.quoted })}
      glance={showsRate(rate, insight) ? `${rate}%` : undefined}
      action={said ? <span className="text-[11px] font-normal">{t("inbox.pipelineWindow")}</span> : undefined}
      opens={Boolean(said) || marked.length > 0}
      padded
    >
      <div className="space-y-3">
        {said && (
          <div>
            <p className="text-[15px] font-medium text-app-ink">{said}</p>
            {before !== null && <p className="mt-0.5 text-sm text-app-muted">{t("inbox.pipelineBefore", { rate: before })}</p>}
          </div>
        )}
        {marked.length > 0 && (
          <div>
            <p className="text-xs text-app-muted-2">{t("inbox.pipelineChase")}</p>
            <ul className="mt-1 space-y-1">
              {marked.map((item) => (
                <li key={item.id}>
                  <Link
                    href={`/inbox/${item.conversation_id}`}
                    className="flex items-center gap-2 py-1 text-sm text-primary hover:underline"
                  >
                    <span className="min-w-0 flex-1 truncate">{item.label || t("inbox.pipelineOpenConversation")}</span>
                    <ArrowRight className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Section>
  );
}
