/**
 * #239 — the response-time report hook. GET /v1/reports/response-time.
 *
 * The definition of every number here lives in `docs/RESPONSE-TIME.md`, and the
 * server computes all of it: this hook does no arithmetic, because a median
 * computed twice is a median that can disagree with itself.
 */
import type {
  PipelineInsightKey,
  PipelineReport,
  PipelineStage,
} from "@loonext/shared";
import { useQuery } from "@tanstack/react-query";

import { useCompanyId } from "@/lib/company/provider";

import { apiFetch } from "./client";
import { keys } from "./keys";

/** A report over days of history moves slowly and is expensive to compute. */
const REPORT_CACHE = { staleTime: 5 * 60_000, gcTime: 60 * 60_000 } as const;

/** Windows the API accepts; anything else is clamped server-side to 30. */
export type ResponseTimeWindow = 7 | 30 | 90;

export interface ResponseTimeSide {
  leads: number;
  answered: number;
  median_seconds: number | null;
}

export interface ResponseTimeReport {
  window: { days: number; since: string; until: string };
  leads: number;
  answered: number;
  unanswered: number;
  /** Who they are, newest first, a hundred at most. Absent from a server behind this page. */
  unanswered_customers?: { conversation_id: string; contact: { id: string; name: string | null; phone_e164: string }; opened_at: string }[];
  median_seconds: number | null;
  p90_seconds: number | null;
  business_hours: ResponseTimeSide;
  after_hours: ResponseTimeSide;
  /**
   * #482: per-number medians, slowest first, ALREADY labelled and already
   * filtered — the server returns an empty list when the leads arrived on one
   * number, because that row would repeat the headline. Nothing here decides
   * whether to show it; the length does.
   */
  by_number: {
    number_e164: string;
    /** What the crew calls it, when somebody named it. */
    label?: string | null;
    phone_number_id: string;
    leads: number;
    answered: number;
    median_seconds: number | null;
  }[];
  /** Null when the owner has not opted in — NOT the same as an empty crew. */
  by_member: { user_id: string; name?: string | null; answered: number; median_seconds: number }[] | null;
  per_member_enabled: boolean;
  baseline: {
    since: string;
    until: string;
    leads: number;
    answered: number;
    median_seconds: number | null;
  } | null;
  baseline_unavailable: string | null;
  improved_by_seconds: number | null;
  split_truncated: boolean;
  split_row_limit: number;
}

export function useResponseTime(days: ResponseTimeWindow = 30) {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: keys.responseTime(companyId, days),
    queryFn: () =>
      apiFetch<ResponseTimeReport>("/v1/reports/response-time", {
        companyId,
        searchParams: { days: String(days) },
      }),
    ...REPORT_CACHE,
    // It names people to answer, and one somebody just answered must be off it.
    staleTime: (query) => (query.state.data?.unanswered ? 0 : REPORT_CACHE.staleTime),
  });
}

/**
 * #354 — GET /v1/reports/pipeline.
 *
 * Same rule as its neighbour above: every number is computed server-side. A win
 * rate computed twice is a win rate that can disagree with itself, and this one
 * is a claim about the customer's own business.
 */
export interface PipelineStageTag {
  stage: PipelineStage;
  tag_id: string;
  name: string;
}

export interface PipelineReportResponse {
  days: number;
  current: PipelineReport;
  previous: PipelineReport;
  win_rate: number | null;
  previous_win_rate: number | null;
  /**
   * Null when there is not enough decided work to say anything honest.
   *
   * #228: ENGLISH, composed by the server, and still here for app builds that
   * predate `insight_key`. This client prefers the key.
   */
  insight: string | null;
  /**
   * The same insight as a catalogue key, for a client that can translate.
   *
   * The server cannot resolve the language itself — `profiles.locale`'s null
   * means "ask the device", which only the client knows — so it names the
   * sentence and the reader's own catalogue answers.
   */
  insight_key: PipelineInsightKey | null;
  /** What to substitute into it. Null exactly when `insight_key` is. */
  insight_vars: Record<string, string> | null;
  stages: PipelineStageTag[];
}

/**
 * #301 — GET /v1/reports/lead-sources: where these customers came from.
 *
 * `coverage` and `note` are computed SERVER-side, like every other number on
 * this page and for the same reason: three clients deciding independently how
 * much of a thin ranking to believe is three chances to show an owner a
 * confidence the others would not.
 */
export interface LeadSourceCount {
  lead_source_id: string;
  name: string;
  /** Attributed automatically, by which line rang. */
  by_number: number;
  /** A person said so. */
  by_person: number;
  total: number;
}

export interface LeadSourceReport {
  days: number;
  sources: LeadSourceCount[];
  /**
   * #232 — conversations that started at the workspace's own website.
   *
   * Disjoint from `sources` and `unknown`: the server credits a widget
   * conversation to the website and to nothing else, so the three add up to
   * `total` and can be drawn as rows in one list.
   */
  widget: number;
  /** Conversations with no source at all. A row, never an omission. */
  unknown: number;
  total: number;
  new_customer?: number;
  returning?: number;
  outreach?: number;
  /** 0–1, or null when the window held no conversations at all. */
  coverage: number | null;
  /** The caveat to print above the table, or null when there is none. */
  note: string | null;
}

export function useLeadSourceReport(days: ResponseTimeWindow = 30) {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: [...keys.pipeline(companyId, days), "lead-sources"] as const,
    queryFn: () =>
      apiFetch<LeadSourceReport>("/v1/reports/lead-sources", {
        companyId,
        searchParams: { days: String(days) },
      }),
    ...REPORT_CACHE,
  });
}

export function usePipelineReport(days: ResponseTimeWindow = 30) {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: keys.pipeline(companyId, days),
    queryFn: () =>
      apiFetch<PipelineReportResponse>("/v1/reports/pipeline", {
        companyId,
        searchParams: { days: String(days) },
      }),
    ...REPORT_CACHE,
  });
}

/**
 * #313 — GET /v1/reports/satisfaction.
 *
 * Same rule as both of its neighbours: every number is computed server-side,
 * INCLUDING the refusal to compute one. `average` is null when the sample is
 * too thin to mean anything, and `sample_too_small` says which kind of nothing
 * that is. Three clients deciding independently when five answers become a
 * trend is three chances to show an owner a number the others would not.
 */
export interface SatisfactionMember {
  user_id: string;
  /** Null when the profile row is missing — our gap, said as such. */
  name: string | null;
  answered: number;
  /** Null when this member alone is under the floor. */
  average: number | null;
}

export interface SatisfactionReport {
  window: { days: number; since: string; until: string };
  asked: number;
  answered: number;
  average: number | null;
  sample_too_small: boolean;
  minimum_sample: number;
  distribution: Record<string, number>;
  poor: number;
  poor_jobs?: { task_id: string; conversation_id: string; score: number; title: string | null }[];
  /** Null when the owner has not turned per-person scores on. */
  by_member: SatisfactionMember[] | null;
  per_member_enabled: boolean;
  baseline: {
    since: string;
    until: string;
    answered: number;
    average: number;
  } | null;
  improved_by: number | null;
  truncated: boolean;
  row_limit: number;
}

export function useSatisfaction(days: ResponseTimeWindow = 30) {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: keys.satisfaction(companyId, days),
    queryFn: () =>
      apiFetch<SatisfactionReport>("/v1/reports/satisfaction", {
        companyId,
        searchParams: { days: String(days) },
      }),
    ...REPORT_CACHE,
  });
}
