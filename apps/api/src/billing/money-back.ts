import { MONEY_BACK_DAYS } from "@loonext/shared";

const WINDOW_MS = MONEY_BACK_DAYS * 24 * 60 * 60_000;

export interface MoneyBack {
  /** The last moment it can be asked for. */
  until: string;
  asked_at: string | null;
}

function time(value: unknown): number | null {
  const parsed = typeof value === "string" ? Date.parse(value) : Number.NaN;
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * Where a workspace stands with the 30-day guarantee, or null when there is nothing to say. The
 * days run from its first paid subscription and don't start again. An approximate start was filled
 * in for workspaces from before it was recorded, so it can't be counted from.
 */
export function moneyBackOf(company: Record<string, unknown>, now = Date.now()): MoneyBack | null {
  const started = time(company.subscription_started_at);
  if (started === null || company.subscription_start_approximate === true) return null;
  const asked = time(company.money_back_asked_at);
  const until = started + WINDOW_MS;
  if (now >= (asked === null ? until : asked + WINDOW_MS)) return null;
  return {
    until: new Date(until).toISOString(),
    asked_at: asked === null ? null : new Date(asked).toISOString(),
  };
}
