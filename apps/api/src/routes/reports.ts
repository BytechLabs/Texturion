/**
 * GET /v1/reports/response-time (#239) — how fast this workspace answers a new
 * customer, and how that changed since they started.
 *
 * WHY THIS EXISTS. The whole market position is that the business which answers
 * first gets the job, and we shipped a product around that claim without ever
 * instrumenting it. A contractor who can watch their median first-response time
 * fall after signing up will not churn and will repeat the number to other
 * contractors. One who cannot is paying a monthly bill for a feeling.
 *
 * THE DEFINITION LIVES IN THE SQL, and `docs/RESPONSE-TIME.md` states it in the
 * words this API and the three clients use. In short: one measurement per
 * conversation. It starts with the first inbound text or missed call and ends
 * with the first human text, callback or answered inbound call. Crew outreach,
 * spam and deleted activity are excluded. Unanswered leads stay in the totals.
 *
 * WHAT THIS LAYER ADDS, and why it is here rather than in SQL:
 *
 *   1. THE BUSINESS-HOURS SPLIT. `isAfterHours` in packages/shared is the one
 *      implementation of the weekday loop, the timezone placement and the #402
 *      date exceptions, and the 20260730002500 migration says why it stays
 *      there: "the shape is enforced there, not here, so the four surfaces share
 *      one rule". A plpgsql copy would be a fifth, and the copy that drifts is
 *      always the one nobody reads.
 *
 *   2. THE ARC. The baseline starts at the first qualifying lead.
 *      The API compares it with the current window once the two stop overlapping.
 *
 *   3. THE PER-MEMBER GATE. `companies.response_stats_per_member` defaults to
 *      FALSE. Per-member numbers are motivating in some crews and toxic in
 *      others, so naming individuals is the owner's choice. Once the owner has
 *      made it, the whole crew sees it — a leaderboard nobody may look at is not
 *      a leaderboard, and the opt-in IS the control.
 */
import {
  companySettingDefault,
  isAfterHours,
  pipelineInsight,
  pipelineInsightKeys,
  pipelineWinRate,
  SATISFACTION_MIN_SAMPLE,
  SATISFACTION_POOR_AT_OR_BELOW,
} from "@loonext/shared";
import type { BusinessHours,HoursException,MissedCallerTotals,PipelineReport } from '@loonext/shared';
import { Hono } from "hono";

import { requireCapability } from "../auth/company";
import { resolveNumberAccess } from "../auth/number-access";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { keysetFilter, unwrap } from "./core/http";
import { buildLeadSourceReport, coverageNote } from '../reports/lead-sources';
import type { LeadSourceRollupRow } from '../reports/lead-sources';
import { loadResponseBaseline } from "../reports/response-baseline";

export const reportsRoutes = new Hono<AppEnv>();

/** Windows the clients offer. Bounded so one request cannot scan all history. */
const ALLOWED_DAYS = [7, 30, 90] as const;
const DEFAULT_DAYS = 30;

/** Rows the RPC returns for the hours split. Reported when it truncates. */
const MAX_ROWS = 5000;
const RATINGS_PAGE_SIZE = 1000;

interface LeadRow {
  conversation_id: string;
  phone_number_id: string | null;
  opened_at: string;
  responded_at: string | null;
  responder_user_id: string | null;
  response_seconds: number | null;
}

interface StatsPayload {
  leads: number;
  answered: number;
  unanswered: number;
  text_first?: number;
  call_first?: number;
  auto_text_sent?: number;
  replied_to_auto_text?: number;
  missed_callers?: MissedCallerTotals;
  median_seconds: number | null;
  p90_seconds: number | null;
  by_member: { user_id: string; answered: number; median_seconds: number }[];
  by_number: {
    phone_number_id: string;
    leads: number;
    answered: number;
    median_seconds: number | null;
  }[];
  rows: LeadRow[];
  row_limit: number;
  truncated: boolean;
}

async function reportMemberNames(
  db: ReturnType<typeof getDb>,
  userIds: string[],
): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (userIds.length === 0) return names;
  const profiles = unwrap<{ user_id: string; display_name: string | null }[]>(
    await db.from("profiles").select("user_id,display_name").in("user_id", userIds),
    "report member names",
  );
  for (const profile of profiles) {
    const name = profile.display_name?.trim();
    if (name) names.set(profile.user_id, name);
  }
  return names;
}

/**
 * #482: attach the number a person would recognise, and suppress the breakdown
 * when it would say nothing.
 *
 * Returns `[]` for a workspace whose leads all arrived on ONE number — which
 * is most of them. The row would be the headline again, and a panel that
 * repeats itself teaches people to stop reading it. More than one number is the
 * honest test of "does this tell you something the headline does not", and it
 * is stricter than "the workspace HAS more than one number": a shop with a
 * spare line nobody rings still only has one number worth comparing.
 *
 * A number whose row we cannot label is dropped, not shown with its id. A
 * report that names a number as a UUID is a report somebody has to decode
 * before they can act on it, and the id is meaningless to the reader either
 * way. That can only happen for a number deleted between the leads arriving and
 * this read, which is exactly when the label is least recoverable.
 */
async function labelledByNumber(
  db: ReturnType<typeof getDb>,
  companyId: string,
  rows: StatsPayload["by_number"],
  /**
   * #581/#106 — the numbers this reader is denied, or null when there are no
   * rules. Belt and braces: the RPC above already drops their leads, so nothing
   * denied should reach here. Filtered again anyway, because this read is the
   * one that turns an id into a REAL PHONE NUMBER, and the two halves failing
   * together is the only way that number reaches a screen. Cheap, and it means
   * neither half is the single point of failure.
   */
  hiddenNumberIds: string[] | null,
): Promise<LabelledNumberRow[]> {
  if (rows.length < 2) return [];

  const { data, error } = await db
    .from("phone_numbers")
    .select("id,number_e164,label")
    .eq("company_id", companyId);
  if (error) throw new Error(`by_number labels failed: ${error.message}`);

  const labels = new Map(
    (data ?? [])
      .filter((row): row is { id: string; number_e164: string; label: string | null } =>
        typeof row.number_e164 === "string" && row.number_e164.length > 0,
      )
      .map((row) => [row.id, { number_e164: row.number_e164, label: row.label?.trim() || null }]),
  );

  const hidden = new Set(hiddenNumberIds);
  const labelled = rows.flatMap((row) => {
    if (hidden.has(row.phone_number_id)) return [];
    const number = labels.get(row.phone_number_id);
    return number ? [{ ...row, ...number }] : [];
  });
  // Re-checked AFTER dropping the unlabelled: if only one survives, we are back
  // to a row that repeats the headline.
  if (labelled.length < 2) return [];

  // Slowest first. The reader's question is "which line is letting people
  // down", and a list ordered by anything else makes them scan for it. A number
  // with no median at all (nobody answered) sorts to the top, because that is
  // the worst answer there is.
  return labelled.toSorted(
    (a, b) => (b.median_seconds ?? Infinity) - (a.median_seconds ?? Infinity),
  );
}

/** How many of them the report names. The count says how many there are. */
const MAX_NAMED_UNANSWERED = 100;

interface UnansweredCustomer {
  conversation_id: string;
  contact: { id: string; name: string | null; phone_e164: string };
  /** When they first wrote or called. */
  opened_at: string;
}

/**
 * D380: the new customers the count is about, newest first. The rows are the
 * ones it was counted from, so the names and the number can't disagree, and a
 * number this reader may not see has left them already.
 */
async function unansweredCustomers(
  db: ReturnType<typeof getDb>,
  companyId: string,
  rows: LeadRow[],
): Promise<UnansweredCustomer[]> {
  const waiting = rows.filter((row) => row.response_seconds === null).slice(0, MAX_NAMED_UNANSWERED);
  if (waiting.length === 0) return [];
  const found = unwrap<unknown>(
    await db
      .from("conversations")
      .select("id,contact:contacts!contact_id(id,name,phone_e164)")
      .eq("company_id", companyId)
      .in("id", waiting.map((row) => row.conversation_id)),
    "unanswered customers",
  ) as { id: string; contact: UnansweredCustomer["contact"] | null }[];
  const contacts = new Map(found.map((row) => [row.id, row.contact]));
  return waiting.flatMap(({ conversation_id, opened_at }) => {
    const contact = contacts.get(conversation_id);
    return contact ? [{ conversation_id, contact, opened_at }] : [];
  });
}

interface LabelledNumberRow {
  phone_number_id: string;
  /** The number a person would recognise, e.g. "+14165551234". */
  number_e164: string;
  /** What the crew calls it, when somebody named it. */
  label: string | null;
  leads: number;
  answered: number;
  median_seconds: number | null;
}

interface CompanyRow {
  timezone: string;
  business_hours: BusinessHours | null;
  business_hours_exceptions: HoursException[] | null;
  response_stats_per_member: boolean;
}

/** The median of a sample, or null when there is nothing to take one of. */
function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  // Even-length samples average the middle pair, matching percentile_cont's
  // linear interpolation at 0.5 — the aggregate the SQL reports. Two different
  // medians for the same data, one in each layer, is precisely the kind of
  // disagreement that makes a customer stop trusting the number.
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

/** One side of the business-hours split. */
function sideOf(rows: LeadRow[]): {
  leads: number;
  answered: number;
  median_seconds: number | null;
} {
  const answered = rows
    .map((row) => row.response_seconds)
    .filter((seconds): seconds is number => seconds !== null);
  return {
    leads: rows.length,
    answered: answered.length,
    median_seconds: median(answered),
  };
}

reportsRoutes.get("/reports/response-time", requireCapability("conversations.read"), async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const companyId = c.get("companyId");
  const requested = Number(c.req.query("days") ?? DEFAULT_DAYS);
  const days = (ALLOWED_DAYS as readonly number[]).includes(requested)
    ? requested
    : DEFAULT_DAYS;

  const [access, companiesRes] = await Promise.all([
    // #581/#106: this report names phone numbers, so it has to know which ones
    // this reader is denied. Null for owners, admins, and any workspace that has
    // never written an access rule, which hides nothing and is the common path.
    resolveNumberAccess(db, {
      companyId,
      userId: c.get("userId"),
      role: c.get("role"),
    }),
    db
      .from("companies")
      .select(
        "timezone,business_hours,business_hours_exceptions," +
          "response_stats_per_member",
      )
      .eq("id", companyId)
      .limit(1),
  ]);
  const companies = unwrap<unknown>(companiesRes, "response-time company lookup") as CompanyRow[];
  const [company] = companies;
  if (!company) {
    // Not a client error: authorization already proved this member belongs to
    // this workspace, so a missing row is our bug. A 404 here would tell the
    // customer their workspace does not exist and hide the real cause.
    throw new Error(`response-time: company ${companyId} has no row`);
  }

  const until = new Date();
  const since = new Date(until.getTime() - days * 24 * 60 * 60 * 1000);

  async function stats(from: Date, to: Date): Promise<StatsPayload> {
    const { data, error } = await db.rpc("api_response_time_stats", {
      p_company_id: companyId,
      p_since: from.toISOString(),
      p_until: to.toISOString(),
      p_max_rows: MAX_ROWS,
      // #581/#106: a denied number's leads leave the report entirely — not just
      // its row in `by_number`, but its contribution to the medians too. Null
      // when there are no access rules, which hides nothing.
      p_hidden_number_ids: access.hiddenNumberIds,
    });
    if (error) {
      throw new Error(`api_response_time_stats failed: ${error.message}`);
    }
    return data as StatsPayload;
  }

  const [current, first] = await Promise.all([
    stats(since, until),
    loadResponseBaseline(db, companyId, until, access.hiddenNumberIds),
  ]);

  // The split. Each lead is classified by WHEN THE CUSTOMER WROTE, not when we
  // answered: the question is how fast we answer a message that arrived out of
  // hours, and grouping by our own reply time would put a 9am answer to a
  // midnight text in the business-hours bucket and flatter it.
  const hours = company.business_hours ?? companySettingDefault("business_hours");
  const exceptions = company.business_hours_exceptions ?? companySettingDefault("business_hours_exceptions");
  const afterHours: LeadRow[] = [];
  const inHours: LeadRow[] = [];
  for (const row of current.rows) {
    const at = new Date(row.opened_at);
    const side = isAfterHours(company.timezone, hours, at, exceptions)
      ? afterHours
      : inHours;
    side.push(row);
  }

  const baseline = "baseline" in first && new Date(first.baseline.until) <= since
    ? first.baseline
    : null;
  const baselineUnavailable = "reason" in first ? first.reason : (baseline ? null : "too_new");
  const improvedBy =
    baseline?.median_seconds != null && current.median_seconds != null
      ? baseline.median_seconds - current.median_seconds
      : null;
  const [memberNames, unansweredNames] = await Promise.all([
    reportMemberNames(
      db,
      company.response_stats_per_member ? current.by_member.map(({ user_id }) => user_id) : [],
    ),
    unansweredCustomers(db, companyId, current.rows),
  ]);

  return c.json({
    window: {
      days,
      since: since.toISOString(),
      until: until.toISOString(),
    },
    leads: current.leads,
    answered: current.answered,
    // Named plainly. This is the leak the issue asks to have named, and it is
    // the number a workspace could otherwise improve by ignoring more leads.
    unanswered: current.unanswered,
    unanswered_customers: unansweredNames,
    text_first: current.text_first ?? current.leads,
    call_first: current.call_first ?? 0,
    auto_text_sent: current.auto_text_sent ?? null,
    replied_to_auto_text: current.replied_to_auto_text ?? null,
    missed_callers: current.missed_callers ?? null,
    median_seconds: current.median_seconds,
    p90_seconds: current.p90_seconds,
    business_hours: sideOf(inHours),
    after_hours: sideOf(afterHours),
    // #482: labelled here rather than in three clients.
    //
    // The RPC returns `phone_number_id`, which is not a thing a person
    // recognises, and resolving it client-side would be the same join written
    // three times — three chances to disagree about which number is which on a
    // screen whose entire job is to be trusted.
    //
    // The single-number rule is decided here too, and that is the more
    // important half: a workspace with one number would see a row that repeats
    // the headline exactly, so the answer is an EMPTY list from the server
    // rather than a condition each client remembers to write. A client cannot
    // get a rule wrong that it was never given.
    by_number: await labelledByNumber(
      db,
      companyId,
      current.by_number,
      access.hiddenNumberIds,
    ),
    // Null, not an empty list: "the owner has not opted in" and "nobody has
    // answered anything" are different facts and the clients say different
    // things about them.
    by_member: company.response_stats_per_member
      ? current.by_member.map((member) => ({ ...member, name: memberNames.get(member.user_id) ?? null }))
      : null,
    per_member_enabled: company.response_stats_per_member,
    baseline: baseline
      ? {
          since: baseline.since,
          until: baseline.until,
          leads: baseline.leads,
          answered: baseline.answered,
          median_seconds: baseline.median_seconds,
        }
      : null,
    baseline_unavailable: baselineUnavailable,
    baseline_progress: "reason" in first && first.reason === "collecting"
      ? { answered: first.answered, required: first.required }
      : null,
    improved_by_seconds: improvedBy,
    // The hours split is computed over the returned rows, so if the RPC capped
    // them the split covers a subset. Said out loud rather than implied — a cap
    // that reports nothing reads as "we looked at everything".
    split_truncated: current.truncated,
    split_row_limit: current.row_limit,
  });
});

/**
 * #354 — GET /v1/reports/pipeline: quoted, won, lost, still out.
 *
 * The conversion the seeded tags have always held and nothing ever read. It
 * needs no new writes: `conversation_tags.created_at` already records when each
 * stage was applied, which is why #354 calls this cheap and calls it the first
 * honest business metric this product could show an owner.
 *
 * Two windows, so the number has a direction. A win rate with nothing to
 * compare it to is a statistic; the same rate against the period before is a
 * thing to act on.
 */
reportsRoutes.get("/reports/pipeline", requireCapability("conversations.read"), async (c) => {
  const db = getDb(getEnv(c.env));
  const companyId = c.get("companyId");
  const { hiddenNumberIds } = await resolveNumberAccess(db, {
    companyId,
    userId: c.get("userId"),
    role: c.get("role"),
  });

  const requested = Number(c.req.query("days") ?? DEFAULT_DAYS);
  const days = (ALLOWED_DAYS as readonly number[]).includes(requested)
    ? requested
    : DEFAULT_DAYS;

  const until = new Date();
  const since = new Date(until.getTime() - days * 24 * 60 * 60 * 1000);
  const previousSince = new Date(since.getTime() - days * 24 * 60 * 60 * 1000);

  async function window(from: Date, to: Date): Promise<PipelineReport> {
    const { data, error } = await db.rpc("api_pipeline_report", {
      p_company_id: companyId,
      p_since: from.toISOString(),
      p_until: to.toISOString(),
      p_hidden_number_ids: hiddenNumberIds,
    });
    if (error) throw new Error(`api_pipeline_report failed: ${error.message}`);
    return data as PipelineReport;
  }

  const [current, previous] = await Promise.all([
    window(since, until),
    window(previousSince, since),
  ]);

  // Which tags the stages currently ARE, so a client can link a stage straight
  // to its list without matching on a name the crew may have changed.
  const tags = unwrap<{ id: string; name: string; pipeline_stage: string }[]>(
    await db
      .from("tags")
      .select("id,name,pipeline_stage")
      .eq("company_id", companyId)
      .not("pipeline_stage", "is", null),
    "pipeline stage tags",
  );

  const insightMessage = pipelineInsightKeys(current);

  return c.json({
    days,
    current,
    // Only the month on the card names its quotes.
    previous: { ...previous, decided: undefined },
    win_rate: pipelineWinRate(current),
    previous_win_rate: pipelineWinRate(previous),
    /*
     * BOTH, and the English is not redundant.
     *
     * `insight` is the sentence an app build that predates these fields
     * renders; `insight_key` + `insight_vars` are what a current one
     * translates. The server cannot resolve the language itself — profiles.locale
     * is nullable and its null means "ask the device", which only the client
     * knows — so it sends the key and lets the reader's own catalogue answer.
     *
     * Same arrangement the payout states got (#339). The sentence comes off the
     * wire when those builds are gone, not before.
     */
    insight: pipelineInsight(current),
    insight_key: insightMessage?.key ?? null,
    insight_vars: insightMessage?.vars ?? null,
    stages: tags.map((tag) => ({
      stage: tag.pipeline_stage,
      tag_id: tag.id,
      name: tag.name,
    })),
  });
});

/**
 * #313 — GET /v1/reports/satisfaction: how customers rate the work.
 *
 * "Report it against the rest: satisfaction alongside response time (#239) is
 * the beginnings of an honest picture of how the business is doing."
 *
 * COMPARED AGAINST THE PREVIOUS WINDOW, NOT THE FOUNDING FORTNIGHT. Response
 * time uses the founding baseline because the arc it tells is "down from 3
 * hours when you started". Ratings cannot: no workspace that existed before
 * this feature has an answer in its first fortnight, so that baseline would
 * report "no baseline" for every customer forever. #354's pipeline report
 * already established the alternative in this same file — the period before,
 * which works from the first month and is what "did the new hire help?" means.
 *
 * THE SAMPLE FLOOR IS APPLIED HERE, not in three clients. An average of three
 * answers is noise, and #313 is explicit that treating noise as data "damages
 * trust faster than it improves service". The server sends null and the reason;
 * a client cannot get a rule wrong that it was never given (#482).
 */
interface RatingRow {
  id: string;
  task_id: string;
  conversation_id: string;
  asked_at: string;
  score: number | null;
  answered_at: string | null;
  rated_user_id: string | null;
  tasks: { title: string };
}

interface SatisfactionSlice {
  asked: number;
  answered: number;
  average: number | null;
  poor: number;
  distribution: Record<string, number>;
  truncated: boolean;
}

/** Mean to one decimal, or null when the sample is too thin to mean anything. */
function averageOf(scores: number[]): number | null {
  if (scores.length < SATISFACTION_MIN_SAMPLE) return null;
  const sum = scores.reduce((total, score) => total + score, 0);
  return Math.round((sum / scores.length) * 10) / 10;
}

function sliceOf(rows: RatingRow[], truncated: boolean): SatisfactionSlice {
  const scores = rows
    .map((row) => row.score)
    .filter((score): score is number => score !== null);
  const distribution: Record<string, number> = {
    "1": 0,
    "2": 0,
    "3": 0,
    "4": 0,
    "5": 0,
  };
  for (const score of scores) {
    distribution[String(score)] = (distribution[String(score)] ?? 0) + 1;
  }
  return {
    asked: rows.length,
    answered: scores.length,
    average: averageOf(scores),
    poor: scores.filter((score) => score <= SATISFACTION_POOR_AT_OR_BELOW)
      .length,
    distribution,
    truncated,
  };
}

/**
 * #301 — GET /v1/reports/lead-sources: where these customers came from.
 *
 * "Where do my customers come from?" is the question every small-business
 * owner asks and almost none can answer, and it is the one with the most money
 * attached. We sit at the exact point where it becomes knowable.
 *
 * The COVERAGE number is the point of this endpoint, not a footnote on it. A
 * ranking built on a third of the conversations could be reordered completely
 * by the other two thirds, and an owner acting on it would be spending real
 * money on an artefact. `buildLeadSourceReport` computes it and `coverageNote`
 * writes the sentence, both in shared code, so a phone and a laptop cannot
 * disagree about how much of this to believe.
 */
reportsRoutes.get(
  "/reports/lead-sources",
  requireCapability("conversations.read"),
  async (c) => {
    const db = getDb(getEnv(c.env));
    const companyId = c.get("companyId");
    const { hiddenNumberIds } = await resolveNumberAccess(db, {
      companyId,
      userId: c.get("userId"),
      role: c.get("role"),
    });

    const requested = Number(c.req.query("days") ?? DEFAULT_DAYS);
    const days = (ALLOWED_DAYS as readonly number[]).includes(requested)
      ? requested
      : DEFAULT_DAYS;

    const until = new Date();
    const since = new Date(until.getTime() - days * 24 * 60 * 60 * 1000);

    const { data, error } = await db.rpc("api_lead_source_report", {
      p_company_id: companyId,
      p_since: since.toISOString(),
      p_until: until.toISOString(),
      p_hidden_number_ids: hiddenNumberIds,
    });
    if (error) {
      throw new Error(`api_lead_source_report failed: ${error.message}`);
    }

    const report = buildLeadSourceReport(
      (data ?? []) as LeadSourceRollupRow[],
      days,
    );
    return c.json({ ...report, note: coverageNote(report) });
  },
);

reportsRoutes.get(
  "/reports/satisfaction",
  requireCapability("conversations.read"),
  async (c) => {
    const env = getEnv(c.env);
    const db = getDb(env);
    const companyId = c.get("companyId");

    const requested = Number(c.req.query("days") ?? DEFAULT_DAYS);
    const days = (ALLOWED_DAYS as readonly number[]).includes(requested)
      ? requested
      : DEFAULT_DAYS;

    const [{ hiddenNumberIds }, companyResult] = await Promise.all([
      resolveNumberAccess(db, {
        companyId,
        userId: c.get("userId"),
        role: c.get("role"),
      }),
      db.from("companies").select("response_stats_per_member").eq("id", companyId).limit(1),
    ]);
    const companies = unwrap<{ response_stats_per_member: boolean }[]>(
      companyResult,
      "satisfaction company lookup",
    );
    const [company] = companies;
    if (!company) {
      throw new Error(`satisfaction: company ${companyId} has no row`);
    }

    const until = new Date();
    const windowMs = days * 24 * 60 * 60 * 1000;
    const since = new Date(until.getTime() - windowMs);
    const priorSince = new Date(since.getTime() - windowMs);

    const rows: RatingRow[] = [];
    while (rows.length <= MAX_ROWS) {
      let ratings = db
        .from("job_ratings")
        .select("id,task_id,conversation_id,asked_at,score,answered_at,rated_user_id,conversations!inner(),tasks!inner(title)")
        .eq("company_id", companyId)
        .is("conversations.deleted_at", null)
        .is("conversations.purged_at", null)
        .eq("conversations.is_spam", false)
        .is("tasks.deleted_at", null)
        .is("tasks.purged_at", null)
        .gte("asked_at", priorSince.toISOString())
        .lt("asked_at", until.toISOString())
        .order("asked_at", { ascending: false })
        .order("id", { ascending: false });
      if (hiddenNumberIds?.length) {
        ratings = ratings.or(
          `phone_number_id.is.null,phone_number_id.not.in.(${hiddenNumberIds.join(",")})`,
          { referencedTable: "conversations" },
        );
      }
      const last = rows.at(-1);
      if (last) {
        ratings = ratings.or(keysetFilter("asked_at", { ts: last.asked_at, id: last.id }));
      }
      const limit = Math.min(RATINGS_PAGE_SIZE, MAX_ROWS - rows.length + 1);
      const page = unwrap(
        await ratings.limit(limit).overrideTypes<RatingRow[], { merge: false }>(),
        "satisfaction ratings",
      );
      rows.push(...page);
      if (page.length < limit) break;
    }
    const truncated = rows.length > MAX_ROWS;
    const capped = truncated ? rows.slice(0, MAX_ROWS) : rows;

    const current = capped.filter(
      (row) => new Date(row.asked_at).getTime() >= since.getTime(),
    );
    const prior = capped.filter(
      (row) => new Date(row.asked_at).getTime() < since.getTime(),
    );

    const now = sliceOf(current, truncated);
    const before = sliceOf(prior, truncated);
    const poorJobs = current
      .filter((row): row is RatingRow & { score: number } =>
        row.score !== null && row.score <= SATISFACTION_POOR_AT_OR_BELOW,
      )
      .toSorted((a, b) => (b.answered_at ?? b.asked_at).localeCompare(a.answered_at ?? a.asked_at))
      .slice(0, 5)
      .map(({ task_id, conversation_id, score, tasks }) => ({
        task_id,
        conversation_id,
        score,
        title: tasks?.title ?? null,
      }));

    // Per member, and only when the owner has said so. Same flag as #239's
    // response stats rather than a second toggle: they are the same decision —
    // "am I looking at people or at the business?" — and splitting it into two
    // switches is how one of them ends up on by accident.
    const byMember = new Map<string, number[]>();
    for (const row of current) {
      if (row.score === null || !row.rated_user_id) continue;
      const list = byMember.get(row.rated_user_id) ?? [];
      list.push(row.score);
      byMember.set(row.rated_user_id, list);
    }

    const names = await reportMemberNames(db, company.response_stats_per_member ? [...byMember.keys()] : []);

    return c.json({
      window: {
        days,
        since: since.toISOString(),
        until: until.toISOString(),
      },
      asked: now.asked,
      answered: now.answered,
      average: now.average,
      // Said out loud rather than left for the client to infer from a null
      // average: "we have not asked enough people" and "the people we asked did
      // not reply" are different sentences on the card.
      sample_too_small:
        now.answered > 0 && now.answered < SATISFACTION_MIN_SAMPLE,
      minimum_sample: SATISFACTION_MIN_SAMPLE,
      distribution: now.distribution,
      // The actionable number. Every one of these already woke somebody the day
      // it happened; this is the count, so a month with three is visible as a
      // pattern rather than as three forgotten pushes.
      poor: now.poor,
      poor_jobs: poorJobs,
      by_member: company.response_stats_per_member
        ? [...byMember.entries()]
            .map(([user_id, scores]) => ({
              user_id,
              // Null rather than "Unknown": a member whose profile row is
              // missing is our gap, and the client says so in its own words.
              name: names.get(user_id) ?? null,
              answered: scores.length,
              // The floor again, per person. A member with four answers shows a
              // count and no average, because the coaching conversation that
              // average would start is about them.
              average: averageOf(scores),
            }))
            .toSorted((a, b) => b.answered - a.answered)
        : null,
      per_member_enabled: company.response_stats_per_member,
      baseline:
        before.average === null
          ? null
          : {
              since: priorSince.toISOString(),
              until: since.toISOString(),
              answered: before.answered,
              average: before.average,
            },
      improved_by:
        before.average !== null && now.average !== null
          ? Math.round((now.average - before.average) * 10) / 10
          : null,
      truncated,
      row_limit: MAX_ROWS,
    });
  },
);
