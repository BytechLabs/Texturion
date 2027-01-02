import type { Locale } from "@loonext/shared";

import type { PayoutAccount } from "@/lib/api/payments";
import type { LeadSourceReport, PipelineReportResponse, ResponseTimeReport, SatisfactionReport } from "@/lib/api/reports";
import type { Usage } from "@/lib/api/types";

import { minutesAgo } from "./clock";
import { DAY } from "./company";

const MONTH = 30 * DAY;
const window = () => ({ days: 30, since: minutesAgo(MONTH), until: minutesAgo(0) });

type Unanswered = NonNullable<ResponseTimeReport["unanswered_customers"]>;

export const responseTime = (unanswered: Unanswered): ResponseTimeReport => ({
  window: window(), leads: 20 + unanswered.length, answered: 20, unanswered: unanswered.length, unanswered_customers: unanswered, median_seconds: 260, p90_seconds: 1500,
  business_hours: { leads: 17, answered: 17, median_seconds: 200 }, after_hours: { leads: 4, answered: 3, median_seconds: 1300 },
  by_number: [], by_member: null, per_member_enabled: false, baseline: null, baseline_unavailable: null, improved_by_seconds: null,
  split_truncated: false, split_row_limit: 5000,
});

export const satisfaction = (): SatisfactionReport => ({
  window: window(), asked: 14, answered: 9, average: 4.7, sample_too_small: false, minimum_sample: 5,
  distribution: { 1: 0, 2: 0, 3: 1, 4: 1, 5: 7 }, poor: 0, by_member: null, per_member_enabled: false, baseline: null,
  improved_by: null, truncated: false, row_limit: 5000,
});

const quotes = { won: 0, lost: 0, open: 0, quoted: 0, open_items: [], open_items_total: 0, median_days_to_win: null };
export const pipeline = (): PipelineReportResponse => ({
  days: 30, current: quotes, previous: quotes, win_rate: null, previous_win_rate: null, insight: null, insight_key: null,
  insight_vars: null, stages: [],
});

export const leadSources = (): LeadSourceReport => ({
  days: 30, sources: [], widget: 0, unknown: 0, total: 0, coverage: null, note: null,
});

export const usage = (locale: Locale): Usage => ({
  status: "quiet", currency: locale === "en" ? "usd" : "cad", period_start: minutesAgo(12 * DAY), period_end: minutesAgo(-18 * DAY),
  included_segments: 2500, used_segments: 312, inbound_segments: 268, overage_segments: 0, cap_segments: 7500,
  projected_overage_cents: 0, overage_projection: null, history: [], delivery: null,
  voice: { used_minutes: 94, included_minutes: 6000, cap_minutes: 18_000, overage_minutes: 0, projected_overage_cents: 0, overage_billed: true },
});

/** Nobody connects a bank here, so asking for a payment explains itself instead. */
export const payoutAccount = (): PayoutAccount => ({
  connected: false, readiness: "not_connected", title: "", detail: "", title_key: "payments.payoutNotConnectedTitle",
  detail_key: "payments.payoutNotConnectedDetail", currency: null, charges_enabled: false, action: null, action_key: null, country: null,
  payouts_enabled: false, details_submitted: false, disabled_reason: null, requirements_due: [], requirements_deadline: null,
});
