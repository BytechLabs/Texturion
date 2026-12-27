/**
 * Company hydration shared by GET /v1/me and GET /v1/company (SPEC §7):
 * safe company columns (never Stripe/Telnyx internals) + numbers summary +
 * registration snapshot (brand and campaign rows).
 */
import {
  copyFor,
  effectiveAwayMessage,
  effectiveEmergencyKeywords,
  effectiveEmergencyMessage,
  effectiveMctbMessage,
  emergencyReplyBody,
  FRONT_DESK_KINDS,
  frontDeskDefaultText,
  frontDeskQuestions,
  identificationSuffix,
  resolveLocale,
  roleHasCapability,
  seatLimit,
  stateMachines,
} from "@loonext/shared";
import type { FrontDeskKind } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

import { moneyBackOf } from "../../billing/money-back";
import type { MoneyBack } from "../../billing/money-back";
import { owesUsRegistration, registrationRowSubmittable } from "../../billing/registration-draft";
import type { RegistrationRow as RegistrationDraftRow } from "../../billing/registration-draft";
import type { Env } from "../../env";
import { applySendMergeFields } from "../../messaging/merge";
import { needsYou } from "../../telnyx/needs-you";
import type { EnablementState, NeedsYou, NumberState, TransferState } from "../../telnyx/needs-you";
import { effectiveCnamDisplayName } from "../../telnyx/voice";

import { unwrap } from "./http";
import { resolveNumberAccess } from "../../auth/number-access";
import type { MemberRole } from "../../context";

/** Customer-visible company columns (SPEC §10: internals stay server-side). */
export const COMPANY_COLUMNS =
  "id,name,country,us_texting_enabled,requested_area_code,timezone,plan,signup_source," +
  // #328: what this workspace is charged in. Every price surface reads it —
  // a screen that renders the wrong currency is the credibility wobble this
  // whole change exists to remove.
  "billing_currency," +
  "subscription_status,paused_at,current_period_start,current_period_end," +
  "overage_cap_multiplier,registration_fee_paid_at,canceled_at," +
  "cancel_at_period_end," +
  // #277 follow-up: whether the win-back answer on the billing screen has been
  // waved away. Beside `canceled_at` because it is meaningless without it — the
  // column only ever says "dismissed at this moment", and which cancellation
  // that refers to is decided by comparing the two.
  "winback_dismissed_at," +
  // Read for the 30-day guarantee, and never served as they are: see withMoneyBack.
  "subscription_started_at,subscription_start_approximate,money_back_asked_at," +
  // #481: what a departing owner has chosen to tell their customers, and
  // whether they have opted in at all. Beside `canceled_at` because the three
  // only make sense together — the message is meaningless without the deadline
  // it lives inside.
  "offramp_message,offramp_opted_in_at," +
  // FEATURE-GAPS Step 1: after-hours away settings. #414:
  // emergency_keyword_enabled belongs beside them because the away message is
  // what asks a customer to reply URGENT in the first place — the switch and
  // the promise have to be readable in one place, or an owner turns one off
  // and leaves the other making an offer nobody answers.
  "business_hours,business_hours_exceptions,away_enabled,away_message," +
  // #232: which line the website widget rings.
  "widget_number_id," +
  "emergency_keyword_enabled,emergency_keywords,emergency_message," +
  // #553: and whether we text the customer BACK, which is a separate choice from
  // whether we notice at all. Added here in the same commit as the schema field,
  // because company-view.writable.test.ts refuses the pairing otherwise — which is
  // exactly what it caught on this change.
  "emergency_reply_enabled," +
  // #552 — THESE FIVE WERE WRITABLE AND UNREADABLE, which is the worst pairing
  // of the two. `PATCH /v1/company` has accepted all of them for months
  // (routes/companies.ts) and this select list never carried any of them, so the
  // value saved fine and the screen went back to showing the default. On Android
  // permanently: `CallingSection.kt` reads `company.ring_strategy`, the model
  // declares `String = "all"`, and an absent key means the default wins forever.
  // On web the control renders with nothing selected at all.
  //
  // The founder reported this shape on the notifications screen and asked us to
  // "find and discover all issues of this kind". This is one, in the calling
  // screen, and `company-view.writable.test.ts` now fails on the next one.
  "after_hours_calls,after_hours_greeting_id," +
  "ring_strategy,ring_seconds," +
  // And a FIFTH, which the new guard found on its first run rather than a person
  // finding it in production: the workspace's default voicemail greeting could be
  // chosen and always read back as "none".
  "voicemail_greeting_id," +
  // #388: the unanswered-lead ladder switches.
  // #228: the language automated texts go out in, and the default every
  // contact without one of its own inherits.
  "locale," +
  // #388: the unanswered-lead ladder switches.
  "lead_chase_enabled,lead_chase_crew_enabled," +
  // How automatic texts behave (holds, rating question, expiry, cooldown).
  "hold_scheduled_on_reply,hold_reminders_on_reply,hold_rating_ask_on_reply," +
  "hold_reminders_unverified_calendar,rating_ask_enabled,rating_ask_delay_hours," +
  "rating_ask_expiry_hours,rating_ask_cooldown_days,scheduled_text_expiry_hours," +
  "reminder_expiry_hours,auto_reply_cooldown_minutes," +
  // #430: whether a push may carry words a person typed. Workspace-wide on
  // purpose — the exposure is the CUSTOMER'S, so it is not each tech's call.
  "push_include_content," +
  // FEATURE-GAPS voice wave: missed-call text-back settings. (D43 deleted
  // forward_to_cell — the browser is the phone; the column is dropped.)
  "mctb_enabled,mctb_message," +
  // D301: the front desk's switch and the owner's own questions.
  "front_desk_enabled,front_desk_questions," +
  // #393: whether a first outbound message carries sender identification.
  // Default false — D4's 2026-07 reversal stands until an owner opts in.
  "first_message_identification," +
  // #225: whether a person STARTING a conversation into a quiet destination
  // must confirm. Only that. Never read by an automated send path — see the
  // column comment and quiet-hours-confirm.test.ts.
  "quiet_hours_confirm_enabled," +
  // #239: whether response-time reporting may name individual members. Default
  // false. Per-member numbers are motivating in some crews and toxic in others,
  // so it is the OWNER'S call, and every client needs to read the switch to
  // know whether to offer the breakdown at all.
  "response_stats_per_member," +
  // #298: whether the tag list is a set one. Every client reads it,
  // because the create affordance in the thread's tag sheet has to
  // disappear rather than fail — being told "no" after typing a name is
  // how somebody puts the category in the notes field instead.
  "tags_locked," +
  // D43 Calls v2: voicemail greeting, screening routing, CNAM pair. #193:
  // cnam_submitted_at = when the effective listing last went to the carrier
  // side (CNAM propagation takes days and Telnyx reports no status, so the
  // timestamp IS the pending state).
  "voicemail_greeting,call_screening,cnam_display_name,caller_id_lookup," +
  "cnam_submitted_at," +
  // Choose-your-number: the staged onboarding pick, so the plan-step review can
  // show "your number" pre-checkout. Cleared once provisioning drains it.
  "chosen_number_e164," +
  // #314: the workspace's two-factor policy. The GRACE DEADLINE has to be
  // readable by every client, not just the owner's settings screen — a member
  // deserves to see the date before it arrives rather than discovering it as
  // a wall.
  "mfa_required_at,mfa_grace_until,pending_plan,pending_plan_effective_at," +
  "created_at,updated_at";

// source + voice_enabled (FEATURE-GAPS voice wave): hosted-vs-purchased and
// voice status, so the web can label keep-your-number rows. failure_reason
// (aliased from provision_failure_reason) + provision_attempts let the app-wide
// banner + the onboarding setting-up checklist branch honestly on a
// provision_failed number — the field name matches GET /v1/numbers' sanitized
// shape. The raw last_provision_error + telnyx_* ids are never selected here.
const NUMBER_COLUMNS =
  "id,status,source,voice_enabled,country,number_e164,requested_number_e164," +
  "label,requested_area_code," +
  "created_at,failure_reason:provision_failure_reason,provision_attempts";

const REGISTRATION_COLUMNS =
  "kind,status,sole_proprietor,rejection_reason,submission_count," +
  "submitted_at,approved_at,rejected_at,deactivated_at,data";

type RegistrationRow = RegistrationDraftRow & Record<string, unknown>;

type RegistrationCompletionStep = "texting" | "business";

type RegistrationOwner = Parameters<typeof owesUsRegistration>[0];

export interface CompanyView {
  [key: string]: unknown;
  numbers: unknown[];
  /** #192: the text-back template that will actually be sent — the owner's
   *  non-blank text, else the product default. Clients render/preview THIS,
   *  never a client-side copy of the default. */
  mctb_effective_message: string;
  /** #192: true when the owner's own text is in effect (mctb_message
   *  non-blank); false means the product default ships. */
  mctb_message_is_custom: boolean;
  /** #393: the EXACT suffix a first outbound message will carry, or null when
   *  the setting is off (or the company has no usable name). Clients append
   *  this string for the composer preview and count its segments — they must
   *  never compose it themselves, because a client-side copy that drifts from
   *  the server's would show a segment count the customer is not billed. */
  first_message_identification_suffix: string | null;
  /** #193: the outbound caller ID actually in effect — the explicit
   *  cnam_display_name when set, else the company name sanitized to the
   *  carrier CNAM alphabet. null only when neither yields a listable name. */
  caller_id_effective: string | null;
  /** #193: where caller_id_effective came from — 'company_name' is the
   *  platform default; 'custom' means the owner set one deliberately. */
  caller_id_source: "custom" | "company_name";
  /** #133: live module ids (e.g. 'voice') — the MEMBER-visible on/off state.
   *  Every calling surface gates on this; GET /v1/billing/modules is
   *  admin-only (it carries billing detail), and gating member UI on it made
   *  every member read as module-off (the tel: personal-cell leak). */
  enabled_modules: string[];
  /** #163: false = native apps hide in-app billing WRITES (plan change,
   *  module toggles) and route everything to the external-browser Stripe
   *  surfaces — the store-rules kill-switch. Config, not a DB column. */
  billing_writes_enabled: boolean;
  registration: {
    brand: Omit<RegistrationRow, "data"> | null;
    campaign: Omit<RegistrationRow, "data"> | null;
    completion_step: RegistrationCompletionStep | null;
  };
  /** What their texting waits on, for somebody who can do it. Null when nothing does, or for the rest of the crew. */
  needs_you: NeedsYou | null;
}

/**
 * #163: in-app billing writes are enabled unless the BILLING_WRITES_DISABLED
 * kill-switch is flipped ("1"/"true"). Lagging clients that predate the field
 * default it to true, so the switch only ever REMOVES affordances.
 */
export function billingWritesEnabled(env: Env): boolean {
  const raw = env.BILLING_WRITES_DISABLED?.trim().toLowerCase() ?? "";
  return raw !== "1" && raw !== "true";
}

/**
 * #228: the language a company's PRODUCT DEFAULTS are previewed in.
 *
 * The previews below exist so three settings screens show what will actually be
 * sent (#414 ask 5, #192). A French workspace shown the English default is that
 * same defect in a second dimension, so every preview resolves the language the
 * send path will resolve.
 */
function companyCopy(company: Record<string, unknown>) {
  return copyFor(
    resolveLocale(null, typeof company.locale === "string" ? company.locale : null),
  );
}

/**
 * #192: stamp the derived text-back fields on a raw companies row — the
 * EFFECTIVE template (owner's non-blank text, else the product default) and
 * whether it is custom. Applied to every surface that returns company
 * settings (GET /v1/me, GET /v1/company, PATCH /v1/company) so clients never
 * hardcode the default.
 */
export function withMctbDerived<T extends Record<string, unknown>>(
  company: T,
): T & { mctb_effective_message: string; mctb_message_is_custom: boolean } {
  const effective = effectiveMctbMessage(
    typeof company.mctb_message === "string" ? company.mctb_message : null,
    companyCopy(company).missedCallTextBack,
  );
  return {
    ...company,
    mctb_effective_message: effective.message,
    mctb_message_is_custom: effective.custom,
  };
}

/**
 * #393: the exact identification suffix a first outbound message will carry,
 * or null when the setting is off.
 *
 * Derived server-side for the same reason as the text-back template above: the
 * clients render a preview and count its segments, and a client-side copy of
 * this string that drifted from the server's would show the customer a segment
 * count they are not billed for. One source of truth, handed over the wire.
 */
export function withIdentificationDerived<T extends Record<string, unknown>>(
  company: T,
): T & { first_message_identification_suffix: string | null } {
  const enabled = company.first_message_identification === true;
  const name = typeof company.name === "string" ? company.name : null;
  return {
    ...company,
    first_message_identification_suffix: enabled
      ? identificationSuffix(name)
      : null,
  };
}

/**
 * #414 ask 5: the away-reply twin of {@link withMctbDerived}.
 *
 * Three clients each carried their own copy of the default away message and
 * previewed it, while the server sent nothing at all when the owner had not
 * written one. Resolving it here makes the Preview panel show what will
 * actually send, and lets the clients delete their literals — nothing kept
 * those three strings equal but luck.
 */
export function withAwayDerived<T extends Record<string, unknown>>(
  company: T,
): T & { away_effective_message: string; away_message_is_custom: boolean } {
  const effective = effectiveAwayMessage(
    typeof company.away_message === "string" ? company.away_message : null,
    companyCopy(company).awayReply,
  );
  return {
    ...company,
    away_effective_message: effective.message,
    away_message_is_custom: effective.custom,
  };
}

/** D301: what the front desk will ask, word for word, what each kind starts as, and its thank you. */
export function withFrontDeskDerived<T extends Record<string, unknown>>(company: T) {
  const locale = resolveLocale(null, company.locale as string | null | undefined);
  const defaults = Object.fromEntries(FRONT_DESK_KINDS.map((kind) => [kind, frontDeskDefaultText(kind, locale) ?? ""])) as
    Record<FrontDeskKind, string>;
  return {
    ...company,
    front_desk_effective_questions: frontDeskQuestions(company.front_desk_questions)
      .map(({ kind, text }) => ({ kind, text: text ?? defaults[kind] })),
    front_desk_default_texts: defaults,
    front_desk_thanks: applySendMergeFields(copyFor(locale).frontDeskThanks, {
      businessName: typeof company.name === "string" ? company.name : null,
    }),
  };
}

/**
 * #460 ask — the emergency twin of {@link withAwayDerived}, and it exists for
 * exactly the same reason that one does.
 *
 * Three settings screens must show what will ACTUALLY be sent, including the
 * safety line the owner cannot remove. Letting each client concatenate that
 * itself would put the one sentence with a safety property behind three
 * hand-written string joins — which is how the away preview came to show a
 * message the server would never send (#414 ask 5). The server composes it; the
 * clients render it.
 *
 * `emergency_effective_keywords` is resolved here too, so the settings warning
 * about an unrecognised reply word is computed against the list the inbound
 * handler will really match on.
 */
export function withEmergencyDerived<T extends Record<string, unknown>>(
  company: T,
): T & {
  emergency_effective_message: string;
  emergency_effective_keywords: string[];
  emergency_message_is_custom: boolean;
  emergency_keywords_are_custom: boolean;
} {
  const owner =
    typeof company.emergency_message === "string"
      ? company.emergency_message
      : null;
  // #228: the preview has to be in the language the send will use. The whole
  // reason this is composed server-side is that three settings screens must
  // show what will ACTUALLY be sent; a French workspace shown the English
  // default would be the same defect in a second dimension.
  const copy = companyCopy(company);
  const effective = effectiveEmergencyMessage(owner, copy.emergencyAck);
  const stored = Array.isArray(company.emergency_keywords)
    ? (company.emergency_keywords as string[])
    : null;
  return {
    ...company,
    // What lands on the customer's phone, safety line included.
    emergency_effective_message: emergencyReplyBody(owner, {
      fallback: copy.emergencyAck,
      safetyLine: copy.emergencySafetyLine,
    }),
    emergency_effective_keywords: [...effectiveEmergencyKeywords(stored)],
    emergency_message_is_custom: effective.custom,
    emergency_keywords_are_custom: (stored ?? []).length > 0,
  };
}

/**
 * #193: stamp the derived caller ID fields on a raw companies row — the
 * EFFECTIVE outbound display name (explicit cnam_display_name, else the
 * company name in the carrier alphabet) and its source. Applied everywhere
 * company settings are returned (GET /v1/me, GET /v1/company,
 * PATCH /v1/company) so every client shows the same default.
 */
export function withCallerIdDerived<T extends Record<string, unknown>>(
  company: T,
): T & {
  caller_id_effective: string | null;
  caller_id_source: "custom" | "company_name";
} {
  const custom =
    typeof company.cnam_display_name === "string" &&
    company.cnam_display_name.length > 0;
  return {
    ...company,
    caller_id_effective: effectiveCnamDisplayName({
      name: company.name as string | null | undefined,
      cnam_display_name: company.cnam_display_name as
        | string
        | null
        | undefined,
    }),
    caller_id_source: custom ? "custom" : "company_name",
  };
}

/**
 * #515 — the workspace's commercial state, and who is told it.
 *
 * These nine columns are the money picture: what the workspace is charged in,
 * when the period renews, the spending ceiling, whether somebody has already
 * cancelled, and the note a departing owner has written for their customers.
 * Every one of them was going to every role, because the ROUTE gate is
 * `workspace.access` — so a tech, a read-only observer and (for the off-ramp
 * message) the whole crew read the owner's wind-down note before being told.
 *
 * Why the projection rather than the gate, which is the part worth writing
 * down:
 *
 *  1. The gate is CORRECT. GET /v1/company is what the app boots on. The
 *     app-wide status banner, the MFA gate, the composer banners, the contact
 *     panel and new-conversation all read it for every role — a member who
 *     cannot load it cannot use the product. The question was never who may
 *     call it; it is what comes back.
 *  2. A gate fix would close nothing. The identical object is the `company`
 *     key of GET /v1/me, which is company-exempt: it never populates
 *     `c.get("role")`, so there is no role for `requireCapability` to read and
 *     no way to gate it without breaking app boot for everybody. Narrow
 *     /v1/company and the same member reads the same fields one header later.
 *     Any fix that is not in the projection is decorative.
 *  3. There is exactly one insertion point and it already carries the caller.
 *     `loadCompanyView` took `caller` for #106's hidden-number filter, so both
 *     call sites inherit this atomically and a third can't forget it.
 *
 * Asked as a CAPABILITY, never `role === "owner" || role === "admin"` (#315):
 * the bookkeeper preset exists precisely to hold the books without the inbox,
 * and a rank check here would lock the one role built for this out of it.
 *
 * OMITTED rather than nulled, deliberately. `canceled_at: null` states that the
 * workspace is not cancelled and `cancel_at_period_end: false` that no
 * cancellation is scheduled — redacting by nulling would put a false answer on
 * the wire. An absent key says only "you were not told". It is also safe on
 * every client: every one of these that a phone models at all is declared
 * `= null` / `= false` in Kotlin (Core.kt) and as an Optional or `@Default` in
 * Swift (Core.swift) — neither models `billing_currency` at all — so a missing
 * key decodes rather than throwing, and on web the only readers are the
 * billing/usage/onboarding screens.
 *
 * NOT here, and this is the half to get right:
 *  - `subscription_status` — the app-wide "this workspace can't send" banner
 *    and the composer gate read it for every role, and GET /v1/me publishes it
 *    per-membership with no gate at all. Withholding it would blind a member
 *    to why sending is refused while hiding nothing.
 *  - the `registration` summary — the member's "waiting on approval" banner is
 *    derived from it (the wizard `data` with the EIN is a different payload and
 *    was never in REGISTRATION_COLUMNS).
 *  - `plan` and its derived `seat_limit` — a tier name is not money, the seat
 *    count discloses it anyway, and its only member-facing reader is the
 *    "Report this" support link.
 *  - `billing_writes_enabled` — a kill switch that clients default to TRUE when
 *    absent, so redacting it would restore the very controls it exists to hide.
 */
export const BILLING_ONLY_COMPANY_FIELDS = [
  "billing_currency",
  "current_period_start",
  "current_period_end",
  "overage_cap_multiplier",
  "registration_fee_paid_at",
  "canceled_at",
  "cancel_at_period_end",
  "pending_plan",
  "pending_plan_effective_at",
  "offramp_message",
  "offramp_opted_in_at",
  // #277 follow-up: whether the win-back answer has been waved away. Withheld
  // for the same reason `canceled_at` beside it is — it is a fact about the
  // workspace winding down, and a tech has no business reading the owner's
  // decisions about leaving off their own boot payload. (The REASON itself is
  // not here at all: it is served by GET /v1/billing/cancellation-reason, so
  // the hottest hydration path in the product runs no extra query for it.)
  "winback_dismissed_at",
] as const;

const BILLING_ONLY_COMPANY_FIELD_SET = new Set<PropertyKey>(BILLING_ONLY_COMPANY_FIELDS);

/**
 * #515: drop {@link BILLING_ONLY_COMPANY_FIELDS} unless the caller holds
 * `billing.manage`. A no-op for owner, admin and bookkeeper.
 */
export function withBillingRedacted<T extends Record<string, unknown>>(
  company: T,
  role: MemberRole,
): T {
  if (roleHasCapability(role, "billing.manage")) return company;
  const fields: Record<PropertyKey, unknown> = { ...company };
  return Object.fromEntries(
    Reflect.ownKeys(fields)
      .filter((key) => !BILLING_ONLY_COMPANY_FIELD_SET.has(key))
      .map((key) => [key, fields[key]]),
  ) as T;
}

/**
 * Fetch the company (soft-deleted companies read as absent), its number list,
 * and its registration snapshot. Returns null when no live company exists.
 */
export async function loadCompanyView(
  db: SupabaseClient,
  companyId: string,
  env: Env,
  // #106: the caller's identity, so a restricted member's hidden numbers are
  // filtered out of the returned list (this view is embedded in GET /v1/company
  // AND GET /v1/me — the hottest hydration path). Owners/admins + no-rules
  // companies resolve unrestricted, so there's no extra query for them.
  caller: { userId: string; role: MemberRole },
): Promise<CompanyView | null> {
  // One round trip: each read needs only companyId, and a missing company is too rare to gate on.
  const [companiesRes, numbersRes, registrationsRes, modulesRes, access] = await Promise.all([
    db
      .from("companies")
      .select(COMPANY_COLUMNS)
      .eq("id", companyId)
      .is("deleted_at", null)
      .limit(1),
    db
      .from("phone_numbers")
      .select(NUMBER_COLUMNS)
      .eq("company_id", companyId)
      .order("created_at", { ascending: true }),
    db
      .from("messaging_registrations")
      .select(REGISTRATION_COLUMNS)
      .eq("company_id", companyId),
    db
      .from("company_modules")
      .select("module")
      .eq("company_id", companyId)
      .is("disabled_at", null),
    resolveNumberAccess(db, { companyId, userId: caller.userId, role: caller.role }),
  ]);
  const [company] = unwrap<unknown>(companiesRes, "company lookup") as Record<string, unknown>[];
  if (!company) return null;
  const mfaProgress = company.mfa_required_at
    ? await db.rpc("workspace_mfa_progress", { p_company_id: companyId, p_user_id: caller.userId })
    : null;
  // A hosted number still waiting on its carrier shows the number asked for.
  const allNumbers = (
    unwrap<unknown[]>(numbersRes, "phone_numbers lookup") as (NumberState & {
      id: string;
      requested_number_e164?: string | null;
    })[]
  ).map(
    ({ requested_number_e164: requested, ...number }) => ({
      ...number,
      number_e164: number.number_e164 ?? requested ?? null,
    }),
  );
  // #106: drop numbers hidden from this member (mirrors GET /v1/numbers). Null
  // hiddenNumberIds = unrestricted (owner/admin, or no access rules) → no-op.
  const hidden = access.hiddenNumberIds;
  const numbers =
    hidden === null
      ? allNumbers
      : allNumbers.filter((n) => !hidden.includes(n.id));
  const registrations = unwrap<unknown>(
    registrationsRes,
    "messaging_registrations lookup",
  ) as RegistrationRow[];
  const modules = unwrap<{ module: string }[]>(
    modulesRes,
    "company_modules lookup",
  );
  const brand = registrations.find((row) => row.kind === "brand");
  const campaign = registrations.find((row) => row.kind === "campaign");
  const needs_you = roleHasCapability(caller.role, "numbers.manage")
    ? await companyNeedsYou(db, companyId, company, brand, campaign, numbers)
    : null;

  // #515: the money columns leave here only for a caller who holds
  // billing.manage. Applied LAST, to the finished payload, so a column carried
  // forward by one of the derive helpers above is covered by the same rule
  // rather than slipping past it.
  return withBillingRedacted(
    {
      ...withSeatDerived(
        withCallerIdDerived(
          withEmergencyDerived(
            withMctbDerived(
              withAwayDerived(
                withFrontDeskDerived(
                  withIdentificationDerived(withLifecycleActions(withMoneyBack(company, caller.role), caller.role)),
                ),
              ),
            ),
          ),
        ),
      ),
      numbers,
      enabled_modules: modules.map((row) => row.module),
      billing_writes_enabled: billingWritesEnabled(env),
      ...(mfaProgress?.data ? { mfa_setup: mfaProgress.data } : {}),
      registration: {
        brand: registrationSummary(brand),
        campaign: registrationSummary(campaign),
        completion_step: registrationCompletionStep(company, brand, campaign),
      },
      needs_you,
    },
    caller.role,
  );
}

/** Asks about transfers only while a number is still on its way in, which is rare. */
async function companyNeedsYou(
  db: SupabaseClient,
  companyId: string,
  company: Record<string, unknown>,
  brand: RegistrationRow | undefined,
  campaign: RegistrationRow | undefined,
  numbers: NumberState[],
): Promise<NeedsYou | null> {
  if (company.subscription_status !== "active") return null;
  const arriving = (source: string) =>
    numbers.some((number) => number.source === source && number.status === "provisioning");
  const [transfers, enablements] = await Promise.all([
    arriving("ported")
      ? db
          .from("port_requests")
          .select("phone_e164,status,telnyx_loa_document_id,telnyx_invoice_document_id")
          .eq("company_id", companyId)
          .in("status", ["draft", "exception"])
      : null,
    arriving("hosted")
      ? db
          .from("text_enablement_orders")
          .select("phone_e164,status")
          .eq("company_id", companyId)
          .eq("status", "failed")
      : null,
  ]);
  return needsYou({
    owesRegistration: owesUsRegistration(company as unknown as RegistrationOwner),
    brand: brand ?? null,
    campaign: campaign ?? null,
    numbers,
    transfers: transfers ? unwrap<TransferState[]>(transfers, "port_requests lookup") : [],
    enablements: enablements ? unwrap<EnablementState[]>(enablements, "text_enablement_orders lookup") : [],
  });
}

function registrationCompletionStep(
  company: Record<string, unknown>,
  brand: RegistrationRow | undefined,
  campaign: RegistrationRow | undefined,
): RegistrationCompletionStep | null {
  if (company.subscription_status !== "active" || !owesUsRegistration(company as unknown as RegistrationOwner)) return null;
  if (campaign?.status === "approved") return null;
  if (!brand || !registrationRowSubmittable(brand)) return "business";
  return campaign && registrationRowSubmittable(campaign) ? null : "texting";
}

function registrationSummary(row: RegistrationRow | undefined) {
  if (!row) return null;
  const { data: _draft, ...summary } = row;
  return summary;
}

/** The 30-day guarantee, for the owner alone: it ends the plan, and only they can do that. */
export function withMoneyBack<T extends Record<string, unknown>>(
  company: T,
  role: MemberRole,
): T & { money_back?: MoneyBack | null } {
  const {
    subscription_started_at: _started,
    subscription_start_approximate: _approximate,
    money_back_asked_at: _asked,
    ...rest
  } = company;
  return (role === "owner" ? { ...rest, money_back: moneyBackOf(company) } : rest) as unknown as T;
}

/**
 * #722: what this member may do to the workspace's billing and lifecycle now.
 *
 * ONE list for two machines: the subscription's (subscribe, update_payment_method,
 * resubscribe) and the workspace's (pause, resume, close). Their action names
 * never collide, so a client asks one question of one field. `paused_at` is
 * read to derive the workspace state and then dropped: the paused fact has its
 * own route (GET /v1/billing/pause) and this view never carried it.
 */
export function withLifecycleActions<T extends Record<string, unknown>>(
  company: T,
  role: MemberRole,
): Omit<T, "paused_at"> & { allowed_actions: readonly string[] } {
  const { paused_at: pausedAt, ...rest } = company;
  const subscription = stateMachines.allowedActions(
    stateMachines.subscriptionMachine,
    company.subscription_status as stateMachines.SubscriptionState,
    role,
  );
  const workspace = stateMachines.allowedActions(
    stateMachines.workspaceMachine,
    stateMachines.workspaceState({
      paused_at: typeof pausedAt === "string" ? pausedAt : null,
    }),
    role,
  );
  return { ...rest, allowed_actions: [...subscription, ...workspace] };
}

/**
 * #392: the seat allowance, served rather than recomputed.
 *
 * Starter 3 / Pro 15 was hardcoded on the API, web, Android and iOS. A pricing
 * lever that requires an App Store review before it is true everywhere is not
 * a lever. Sending the number means a client renders server truth and can
 * never show a figure the API will refuse — the failure that reads as a bug at
 * the exact moment an owner is trying to add somebody.
 */
export function withSeatDerived<T extends Record<string, unknown>>(
  company: T,
): T & { seat_limit: number } {
  return {
    ...company,
    seat_limit: seatLimit(
      typeof company.pending_plan === "string"
        ? company.pending_plan
        : (typeof company.plan === "string" ? company.plan : null),
    ),
  };
}
