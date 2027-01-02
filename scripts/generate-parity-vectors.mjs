#!/usr/bin/env node
/**
 * [#376] Generate the cases all three clients must agree on.
 *
 *   node scripts/generate-parity-vectors.mjs          # write
 *   node scripts/generate-parity-vectors.mjs --check  # fail if stale (CI)
 *
 * ---------------------------------------------------------------------------
 * WHY THIS EXISTS.
 *
 * `packages/shared` is shared by two of four clients. Kotlin and Swift cannot
 * import TypeScript, so Android and iOS reimplement every rule they need — each
 * one exists three times, and the test strategy pins the copies in parallel by
 * hand rather than deriving them.
 *
 * #376 names that as the root cause behind #338's parity drift, and it is right:
 * a rule change needs three edits and nothing enforces the third. The 35-gap
 * audit, the #257–#273 defect batch and #268's "iOS fix never ported" are all
 * symptoms.
 *
 * #376's devil's advocate is also right that three implementations of a
 * hundred-line rule is not obviously wrong — native clients want native idiom,
 * and codegen across three toolchains would be heavier than the problem. So the
 * action is the narrow one it identifies: **nothing currently tells you the
 * other two copies exist**, and nothing checks that they agree.
 *
 * This generates the CASES, not the code. Three implementations stay; they are
 * asserted against identical inputs, so a divergence is a failing build rather
 * than a founder noticing a wrong number on a screen.
 *
 * ---------------------------------------------------------------------------
 * WHICH RULES, AND WHY ONLY THESE.
 *
 * #376's first acceptance is a written list of what must be identical. It is
 * here rather than in a document, because a list that is not the input to
 * anything drifts from what is actually checked.
 *
 *   segments  What a customer is BILLED and what the composer promises. A
 *             divergence charges differently from the server, or tells someone
 *             a message is one part when it bills as two. Encoding choice is
 *             the subtle half: one non-GSM character silently cuts capacity
 *             from 160 to 70.
 *
 *   nanp      Destination VALIDITY and the quiet-hours clock (#292). A
 *             divergence blocks a real number, permits an unreachable one, or
 *             texts somebody at 3am because a client put their area code in the
 *             wrong timezone.
 *
 * DELIBERATELY NOT INCLUDED, and each for a stated reason rather than by
 * omission:
 *
 *   merge-fields, mms, send-failures  These matter, and they are the obvious
 *             next entries. They are left out of the FIRST pass on purpose:
 *             a vector file nobody reads is worse than none, and the two above
 *             are the ones where a divergence costs money or wakes somebody up.
 *             Adding a rule here is a function and a list entry.
 *
 *   business-hours display, error copy  Presentation. A platform is allowed to
 *             phrase things its own way, and forcing character-identical copy
 *             across three clients would be pinning the wrong thing.
 *
 *   rejections  ADDED for #352, and carefully: it pins which FIELD a carrier
 *             rejection sends the customer to, and whether the reason was
 *             recognised at all — never the wording. The exclusion above still
 *             holds; the copy is free and the routing is not. A client that
 *             focuses the wrong field walks somebody through re-entering the
 *             one thing that was already right, then charges them another
 *             multi-day carrier review for it.
 *
 *             It earned its place by failing first. The obvious spelling of the
 *             matcher is a word-boundary regex, and `\bein\b` does not match
 *             `EIN_MISMATCH` — an underscore is a word character. Every coded
 *             reason a carrier sends is underscore-separated, so the whole
 *             catalogue matched NOTHING while reading as correct. That is the
 *             precise failure a hand-port repeats, in a language where `\b` is
 *             a backspace escape rather than a boundary.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { estimateSegments } from "../packages/shared/src/segments.ts";
import { formatMoney } from "../packages/shared/src/billing-currency.ts";
import { emergencyOrServiceCode, isUsCaDestination, lookupAreaCode, messagePhones, NANP_AREA_CODES, normalizeNanpInput } from "../packages/shared/src/nanp.ts";
import { explainRejection, explainTextingFailure, readRejection } from "../packages/shared/src/rejection-guidance.ts";
import { avatarInitials } from "../packages/shared/src/avatar-initials.ts";
import { prepaidConversionCopy } from "../packages/shared/src/prepaid-conversion-copy.ts";
/*
 * The SECTION file, not `catalog.ts`. The catalogue re-exports its sections
 * with extensionless specifiers, which Node's type-stripping loader cannot
 * resolve; a section imports only a type, which is erased. Every key this
 * script resolves lives under `settings.`, so the narrower import is also the
 * honest one.
 */
import { settingsEn } from "../apps/web/src/i18n/sections/settings.ts";
import { lastCompleteMonth } from "../packages/shared/src/usage-export.ts";
import { parseQuickAdd } from "../packages/shared/src/quick-add.ts";
import { taskNameFromText, textSaysMore } from "../packages/shared/src/task-name.ts";
import { parseReferenceTokens, referenceQueryAt } from "../packages/shared/src/task-references.ts";
import { callLooksSpam } from "../packages/shared/src/call-screening.ts";
import { CALL_ROUTINGS } from "../packages/shared/src/call-routing.ts";
import { CALL_END_REASONS } from "../packages/shared/src/call-end-reasons.ts";
import { tagSelectionState, tagToggleAction } from "../packages/shared/src/tag-selection.ts";
import { timestampShape } from "../packages/shared/src/timestamp-shape.ts";
import { widgetSnippet } from "../apps/web/src/lib/marketing/widget-snippet.ts";
import {
  paymentAmountProblem,
  paymentRequestCancellable,
  paymentRequestLabel,
  paymentRequestState,
  payoutReadiness,
} from "../packages/shared/src/payments.ts";

/** The English half of the catalogue, for the vectors above. */
const englishPrepaidCopy = (key) => {
  const [section, name] = key.split(".");
  const value = section === "settings" ? settingsEn[name] : undefined;
  if (typeof value !== "string") {
    throw new TypeError(`no English for ${key} — the vectors cannot be generated`);
  }
  return value;
};

const OUT_DIR = join("packages", "shared", "vectors");

function moneyVectors() {
  return [
    [125_050, "cad", "cad", "fr-CA"],
    [3900, "cad", "cad", "fr-CA"],
    [500, "usd", "cad", "fr-CA"],
    [500, "cad", "usd", "fr-CA"],
    [-5050, "cad", "cad", "fr-CA"],
    [125_050, "usd", "usd", "en"],
    [500, "usd", "cad", "en"],
  ].map(([cents, currency, audience, locale]) => ({
    cents,
    currency,
    audience,
    locale,
    expected: formatMoney(cents, currency, audience, locale),
  }));
}

/**
 * The segment inputs. Chosen to cover every boundary the three implementations
 * could disagree on rather than to be representative traffic — a vector set of
 * ordinary messages proves nothing, because ordinary messages are the case
 * everybody gets right.
 */
const SEGMENT_INPUTS = [
  "",
  "hi",
  // Exactly the single-segment GSM-7 ceiling, and one past it. The one-past
  // case also crosses into concatenation, where capacity drops to 153.
  "a".repeat(160),
  "a".repeat(161),
  "a".repeat(306),
  "a".repeat(307),
  // GSM-7 extension characters cost TWO septets. A client counting them as one
  // under-reports the bill by a segment at the boundary.
  "€".repeat(80),
  `${"a".repeat(159)}€`,
  // One non-GSM character drops the whole message to UCS-2 and capacity to 70.
  // This is the divergence that would be least visible and cost the most.
  "café",
  "e".repeat(70),
  "é".repeat(70),
  "é".repeat(71),
  // An emoji is a surrogate PAIR: two UTF-16 code units, not one character.
  "👍",
  "👍".repeat(35),
  "👍".repeat(36),
  // Newlines and the GSM-7 escape set inside otherwise plain text.
  "line one\nline two",
  "50% off {} [] ~ | ^",
];

/**
 * The NANP inputs. Real area codes across several timezones, plus every shape
 * of malformed input a client might handle differently.
 */
const PHONE_INPUTS = [
  "",
  "(416) 555-0182",
  "14165550182",
  "+1 (416) 555-0182",
  "416.555.0182",
  "+44 7700 900123",
  "011 44 7700 900123",
  "+1212555012",
  "416555018",
  "416555018212",
  "416X5550182",
  "+18765550123",
  "9005550123",
  "9765550123",
  "4169760123",
  "5005550123",
  "5015550123",
  ...Object.entries(NANP_AREA_CODES)
    .filter(([npa, area]) => npa.startsWith("5") && !area.geographic)
    .map(([npa]) => `${npa}5550123`),
  ...["800", "833", "844", "855", "866", "877", "888"].map((npa) => `${npa}5550123`),
  "211", "311", "411", "511", "611", "711", "811", "911",
  "112",
  "988",
  " 988 ",
  "+911",
  " 911 ",
  "9112",
];

const MESSAGE_PHONE_BODIES = [
  "Call (416) 555-0182 or +1 800-555-0182.",
  "📞 212.555.0182, please.",
  "Numbers: 4165550182\n2125550199",
  "(4165550182) and (+14165550182)",
  "Phone:4165550182.",
  "The number is +44 7700 900123 or 011 44 7700 900123.",
  "Overlong: 1234165550182 or 416-555-018299.",
  "Unsupported: 876-555-0182 or 900-555-0182 or 911.",
  "Parts ABC4165550182 and 4165550182X and é4165550182.",
  "https://example.test/quote?number=4165550182 and www.example.test/2125550182",
  "Message 4165550182@example.test or example.test/4165550182",
  "No number here",
];

const NANP_INPUTS = [
  "+14155550123", // 415 California
  "+12125550123", // 212 New York
  "+13065550123", // 306 Saskatchewan, which does not observe DST
  "+16135550123", // 613 Ontario
  "+19075550123", // 907 Alaska
  "+18085550123", // 808 Hawaii
  "+17875550123", // 787 Puerto Rico
  "+18005550123", // toll-free
  "+15555550123", // 555, not a real area code
  "+447700900123", // UK, outside the NANP
  "+1415555012", // one digit short
  "+141555501234", // one digit long
  "4155550123", // no plus
  "",
  "not a number",
];

function segmentVectors() {
  return SEGMENT_INPUTS.map((text) => ({
    // The text itself, so a failure names the input rather than an index.
    text,
    ...estimateSegments(text),
  }));
}

function phoneInputVectors() {
  return PHONE_INPUTS.map((raw) => ({
    raw,
    normalized: normalizeNanpInput(raw),
    serviceCode: emergencyOrServiceCode(raw),
  }));
}

function messagePhoneVectors() {
  return MESSAGE_PHONE_BODIES.map((body) => ({ body, phones: messagePhones(body) }));
}

function nanpVectors() {
  return NANP_INPUTS.map((e164) => {
    const entry = lookupAreaCode(e164);
    return {
      e164,
      is_us_ca: isUsCaDestination(e164),
      // Null for anything the lookup does not recognise, which is itself a
      // case worth pinning: a client that invented a timezone here would text
      // somebody at the wrong hour.
      timezone: entry?.timezone ?? null,
      // COUNTRY, not `region`. The TypeScript entry also carries a US state or
      // Canadian province, and both mobile ports deliberately carry a narrower
      // `NanpEntry { country, timezone }` because nothing on a phone renders a
      // state. Pinning `region` would fail two implementations for a field they
      // correctly do not have.
      //
      // The rule this taught, worth more than the fix: vectors pin the SHARED
      // contract, not the richest implementation's. A vector file that asserts
      // one client's extras is a vector file that has to be argued with instead
      // of trusted.
      country: entry?.country ?? null,
    };
  });
}

/**
 * Rejection reasons, in the shapes carriers actually send: coded and
 * underscore-separated, as prose, wrapped in a ticket reference, and a few
 * nobody has a mapping for. The unrecognised ones matter most — a client that
 * invented guidance there would hide the only concrete thing the customer was
 * given.
 */
const REJECTION_INPUTS = [
  ["registration", "BRAND_LEGAL_NAME_MISMATCH"],
  ["registration", "EIN_MISMATCH"],
  ["registration", "The Tax ID provided does not match IRS records."],
  ["registration", "Rejected (ref 88213): federal tax id could not be verified"],
  ["registration", "CAMPAIGN_OPT_IN_INSUFFICIENT"],
  ["registration", "WEBSITE_UNVERIFIED"],
  ["registration", "SAMPLE_MESSAGE_CONTENT_MISMATCH"],
  ["registration", "USE_CASE_MISMATCH"],
  ["registration", "ADDRESS_MISMATCH"],
  ["registration", "ENTITY_TYPE_MISMATCH"],
  ["registration", "CONTACT_UNREACHABLE"],
  // Recognised, and deliberately routed to NO field: no edit to this form
  // releases a brand somebody else registered.
  ["registration", "DUPLICATE_BRAND"],
  ["registration", "TCR-9911 anomaly, see portal"],
  ["port", "ACCOUNT_NUMBER_MISMATCH"],
  ["port", "Invalid port-out PIN supplied"],
  ["port", "LOA_SIGNATURE_INVALID"],
  ["port", "INVOICE_ILLEGIBLE"],
  // A document named beside the detail that is wrong on it is about the detail.
  ["port", "Service address does not match the bill"],
  ["port", "ENTITY_NAME_MISMATCH"],
  ["port", "SERVICE_ADDRESS_MISMATCH"],
  ["port", "PENDING_ORDER_EXISTS"],
  ["port", "NUMBER_NOT_ACTIVE"],
  ["port", "AUTH_PERSON_MISMATCH"],
  ["port", "LOCATION_MISMATCH"],
  ["port", "PASSCODE_PIN_INVALID"],
  ["port", "FOC_REJECTED"],
  ["port", "SPI_REJECT_47"],
  // Several objections in one refusal, with and without words of the carrier's own.
  ["port", "ACCOUNT_NUMBER_MISMATCH; LOCATION_MISMATCH; ACCT_NO_INVALID"],
  ["port", "ENTITY_NAME_MISMATCH; SPI_REJECT_47; Call us about this line"],
  ["port", '{"code":"X9", "detail": 3}'],
  ["texting", "This number's carrier doesn't support hosted messaging (Telnyx status: ineligible_carrier)"],
  ["texting", "Carrier rejected the hosted-messaging order (Telnyx status: carrier_rejected)"],
  ["texting", "The hosted-messaging order failed (Telnyx status: failed)"],
  // A port reason read against the registration catalogue must NOT resolve.
  // Being told to check a phone bill would send somebody hunting the wrong
  // document entirely.
  ["registration", "ACCOUNT_NUMBER_MISMATCH"],
  ["port", "CAMPAIGN_OPT_IN_INSUFFICIENT"],
  ["registration", ""],
];

function rejectionVectors() {
  return REJECTION_INPUTS.map(([domain, reason]) => {
    const guidance = domain === "texting"
      ? explainTextingFailure(reason)
      : explainRejection(domain, reason);
    const reading = domain === "texting" ? null : readRejection(domain, reason);
    return {
      domain,
      reason,
      // Whether we claim to understand it.
      recognised: guidance !== null,
      // WHERE it sends them. Null is a real answer and is pinned as one.
      field: guidance?.field ?? null,
      // How many different things there are to fix, and which words of the
      // carrier's own are left to show. A code is never among them.
      explained: reading?.known.length ?? null,
      said: reading?.said ?? null,
    };
  });
}

/**
 * #582 — the two letters in an avatar.
 *
 * It earned a place here the way `rejections` did: by having been wrong. The rule
 * existed FIVE times and the five disagreed — two of them on one screen, so one
 * contact was two people at a glance, and both phones showed `(5` for every unnamed
 * contact because the badge is handed a formatted phone number and they took its
 * first character. There is one implementation now, and these are what hold the two
 * hand-ports to it.
 *
 * Chosen for the boundaries a reimplementation gets wrong rather than for typical
 * names: a middle name (first-plus-LAST, the case that differed), a name that is
 * really a phone number, a leading digit, punctuation-only words, and characters
 * outside the basic plane — where indexing by code unit returns half a character.
 */
const AVATAR_INITIALS_INPUTS = [
  "Sam Founder",
  // The disagreement that was visible on one screen.
  "Ana Maria Rojas",
  "Maria de los Angeles Cruz",
  // An unnamed contact shows as its formatted number. `(5` is not initials.
  "(415) 555-0134",
  "+1 415 555 0134",
  "",
  "   ",
  "--",
  "Cher",
  "X",
  // A business is allowed to start with a digit.
  "4th Street Deli",
  "24 Hour Plumbing",
  "Jean - Rojas",
  // A letter built from a surrogate pair must survive whole.
  "\u{1D49C}lice Rojas",
  // An emoji is neither letter nor digit: the word is skipped and the name wins.
  "\u{1F642} Rojas",
  "Ana\u{1F642} Rojas",
  // Precomposed, then DECOMPOSED. Both must answer the same on all three clients.
  "\u00C9mile Zola",
  "E\u0301mile Zola",
  "ana rojas",
];

/**
 * #583/D131 — every plan pairing, with and without a figure.
 *
 * The pairings are the whole space (two plans, either direction, plus the
 * same-plan cases the route refuses but the copy must still compose), and the
 * amount is passed pre-formatted so a client's own money formatting is not
 * retested here — it has its own vectors.
 *
 * The null case is the one worth having: a row written before the conversion
 * columns existed sends no figure, and the sentences must then promise no number
 * rather than an empty one. "puts  back on your account" shipped once in a
 * neighbouring feature for exactly this reason.
 */
const PREPAID_COPY_INPUTS = [
  ["starter", "pro", "$217.50"],
  ["pro", "starter", "$592.50"],
  ["starter", "pro", "CA$298"],
  ["pro", "starter", "US$1,090"],
  ["starter", "starter", "$29"],
  ["pro", "pro", "$79"],
  ["starter", "pro", null],
  ["pro", "starter", null],
];

/**
 * #228 — the vectors stay ENGLISH, and that is the decision rather than the
 * default.
 *
 * What these pin is the RULE: which sentence each case gets, where the credit
 * goes, that a null figure promises no number. Both phone ports check them
 * with their own English resolution. Generating them in the reader's language
 * would test a catalogue instead, which is a different job and is done in the
 * module's own test.
 */
function prepaidConversionCopyVectors() {
  return PREPAID_COPY_INPUTS.map(([fromPlan, toPlan, credit]) => ({
    from_plan: fromPlan,
    to_plan: toPlan,
    credit,
    ...prepaidConversionCopy(fromPlan, toPlan, credit, englishPrepaidCopy),
  }));
}

/**
 * #595 — the period the usage export offers by default.
 *
 * Chosen for what three calendar implementations disagree about, not for typical
 * months: the year boundary, a 30-day month, February in a common year, a leap
 * year, and both century rules. Kotlin has `YearMonth.lengthOfMonth` and Swift has
 * `Calendar.range(of:in:for:)`, so the ports will almost certainly be right — and
 * "almost certainly" is what a vector file is for.
 */
const LAST_COMPLETE_MONTH_INPUTS = [
  [2026, 8],
  [2026, 1],
  [2026, 5],
  [2026, 3],
  [2024, 3],
  [2100, 3],
  [2000, 3],
  [2026, 12],
  [2026, 10],
];

function lastCompleteMonthVectors() {
  return LAST_COMPLETE_MONTH_INPUTS.map(([year, month]) => ({
    year,
    month,
    ...lastCompleteMonth(year, month),
  }));
}

function avatarInitialsVectors() {
  return AVATAR_INITIALS_INPUTS.map((name) => ({
    name,
    initials: avatarInitials(name),
  }));
}

/**
 * #224 — the six-state answer a payment request shows, and the bounds on the
 * amount.
 *
 * This meets the bar the header sets for inclusion — "a divergence costs money
 * or wakes somebody up" — more directly than anything already here. The state is
 * DERIVED from four fields with a precedence order, and the two cases that
 * decide it are both ones a reimplementation gets wrong by writing the obvious
 * switch: a request that was cancelled and then paid anyway must read PAID (the
 * money is real, and reading it as cancelled is how a customer is chased for a
 * bill they settled), and a request that was refunded AFTER being disputed must
 * read DISPUTED (a chargeback needs somebody; a refund does not).
 *
 * The amount bounds are here for the same reason the segment ceiling is: a
 * client that disagrees about the floor mints a link Stripe will refuse, and one
 * that disagrees about the ceiling lets a missed decimal turn $450 into $45,000
 * on somebody else's card.
 *
 * Readiness is included and the COPY is not, per the header's standing rule:
 * which of five states an account is in decides whether a control appears at
 * all; the sentence beside it is presentation and each platform may phrase it.
 */
const PAYMENT_STATE_INPUTS = [
  { status: "requested" },
  { status: "paid" },
  { status: "cancelled" },
  { status: "expired" },
  { status: "requested", paid_at: "2026-08-01T00:00:00Z" },
  // Cancelled, then paid anyway. Reads PAID.
  { status: "cancelled", paid_at: "2026-08-01T00:00:00Z" },
  // Expired, then paid anyway. Same reasoning.
  { status: "expired", paid_at: "2026-08-01T00:00:00Z" },
  { status: "paid", paid_at: "2026-08-01T00:00:00Z", refunded_at: "2026-08-02T00:00:00Z" },
  { status: "paid", paid_at: "2026-08-01T00:00:00Z", disputed_at: "2026-08-02T00:00:00Z" },
  // Disputed AND refunded. Reads DISPUTED.
  {
    status: "paid",
    paid_at: "2026-08-01T00:00:00Z",
    refunded_at: "2026-08-03T00:00:00Z",
    disputed_at: "2026-08-02T00:00:00Z",
  },
];

const PAYMENT_AMOUNT_INPUTS = [
  0, 1, 99, 100, 101, 25_000, 2_499_999, 2_500_000, 2_500_001, 100_000_000, 1000.5, -500,
];

const PAYOUT_ACCOUNT_INPUTS = [
  null,
  { connected: false, charges_enabled: false, details_submitted: false },
  { connected: true, charges_enabled: false, details_submitted: false },
  { connected: true, charges_enabled: false, details_submitted: true },
  {
    connected: true,
    charges_enabled: false,
    details_submitted: false,
    disabled_reason: "requirements.past_due",
  },
  {
    connected: true,
    charges_enabled: false,
    details_submitted: false,
    disabled_reason: "rejected.fraud",
  },
  {
    connected: true,
    charges_enabled: false,
    details_submitted: true,
    disabled_reason: "requirements.past_due",
  },
  { connected: true, charges_enabled: true, details_submitted: true },
  // Charges on despite a disabled reason. Stripe decides, and it says yes.
  {
    connected: true,
    charges_enabled: true,
    details_submitted: true,
    disabled_reason: "requirements.pending_verification",
  },
];

function paymentVectors() {
  return [
    ...PAYMENT_STATE_INPUTS.map((row) => ({
      kind: "state",
      row,
      state: paymentRequestState(row),
      label: paymentRequestLabel(paymentRequestState(row)),
      cancellable: paymentRequestCancellable(row),
    })),
    ...PAYMENT_AMOUNT_INPUTS.map((cents) => ({
      kind: "amount",
      cents,
      // Null is a real answer — it means the amount is chargeable.
      problem: paymentAmountProblem(cents),
    })),
    ...PAYOUT_ACCOUNT_INPUTS.map((account) => ({
      kind: "readiness",
      account,
      readiness: payoutReadiness(account),
    })),
  ];
}

// #689 A: the quick-add line. Wednesday 11 November 2026, 10:30 in Toronto.
const QUICK_ADD_NOW = "2026-11-11T15:30:00Z";
const QUICK_ADD_MEMBERS = [
  { userId: "00000000-0000-4000-8000-000000000001", name: "Rehman Ahmad" },
  { userId: "00000000-0000-4000-8000-000000000002", name: "Sam Rivera" },
  { userId: "00000000-0000-4000-8000-000000000003", name: "Samantha Cho" },
  { userId: "00000000-0000-4000-8000-000000000004", name: "Mike Ross" },
  { userId: "00000000-0000-4000-8000-000000000005", name: "José Díaz" },
];
const QUICK_ADD_LABELS = [
  { id: "l1", name: "warranty" },
  { id: "l2", name: "boiler" },
];
const QUICK_ADD_INPUTS = [
  ["Fix furnace @rehman tomorrow 9am #urgent"],
  ["Order the part"],
  ["tomorrow 9am"],
  ["Call back today"],
  ["Call back today", { now: "2026-11-11T12:00:00Z" }],
  ["x tmrw"],
  ["x tonight"],
  ["x tonight 8pm"],
  ["x friday"],
  ["x mon"],
  ["x wednesday"],
  ["x this friday"],
  ["x next friday"],
  ["x next sunday"],
  ["x next week"],
  ["x next week", { now: "2026-11-09T15:30:00Z" }],
  ["x in 2 days"],
  ["x in 2 weeks 3pm"],
  ["x in 3 hours"],
  ["x in 45 min"],
  ["x in 0 days"],
  ["x 2026-12-25"],
  ["x 2026-02-30"],
  ["x dec 25 noon"],
  ["x 25 dec 14:30"],
  ["x december 3rd"],
  ["x 3rd december"],
  ["x nov 5"],
  ["x nov 11"],
  ["x feb 29"],
  ["x feb 30"],
  ["we may need parts"],
  ["x 5pm"],
  ["x 9am"],
  ["x tomorrow 12am"],
  ["x tomorrow 12pm"],
  ["x tomorrow 9:30pm"],
  ["x tomorrow 14:00"],
  ["x tomorrow noon"],
  ["x tomorrow at 9"],
  ["x tomorrow at 2"],
  ["x tomorrow at 12"],
  ["x tomorrow at 15"],
  ["x 9am tomorrow"],
  ["x tomorrow 25:00"],
  ["x tomorrow 13pm"],
  ["Room 9"],
  ["x tomorrow 9am", { timeZone: "America/Los_Angeles" }],
  ["x tomorrow 9am", { timeZone: "UTC" }],
  ["x tomorrow 9am", { timeZone: "America/Regina" }],
  ["x today", { now: "2026-11-12T03:30:00Z" }],
  ["x march 15 9am"],
  ["x march 13 9am"],
  ["x @me"],
  ["x @me", { selfUserId: "00000000-0000-4000-8000-000000000002" }],
  ["x @reh"],
  ["x @ahmad"],
  ["x @sam"],
  ["x @samx"],
  ["x @samantha"],
  ["ask @sa"],
  ["ask @nobody"],
  ["x @REHMAN, please"],
  ["x @rehman @sam"],
  ["meet @ the shop"],
  ["x #low #urgent"],
  ["x #high"],
  ["x #Boiler #warranty #boiler"],
  ["x #unknown"],
  ["item # 4"],
  ["Follow up #T-142 #contact-1a2b3c4d #conv-abcdef01 tomorrow"],
  ["  Fix   it ,  tomorrow.  "],
  [""],
  ["x tomorrow friday 9am 5pm"],
  ["Monday's meeting and sunroom fix"],
  ["#urgent"],
  ["x @rehman and @sam @sam"],
  ["send Mike and Jose to the Henderson house Tuesday to Thursday"],
  ["Send Mike, José to the shop friday"],
  ["send Mike the invoice"],
  ["send Mike and Bob to the shop"],
  ["send Mike Ross and Jose tomorrow"],
  ["Envoyer Mike et Jose chez Tremblay du mardi au jeudi"],
  ["Envoyez Mike à Laval demain à 9h"],
  ["Réparer la fournaise demain 9h"],
  ["Réparer la fournaise demain matin"],
  ["Appeler Marie aujourd’hui à 14 h 30"],
  ["Appeler Marie après-demain"],
  ["Appeler Marie apres demain a 8h"],
  ["Livrer le 12 novembre à midi"],
  ["Livrer le 1er décembre 2026 avant 14h"],
  ["Inspection vendredi prochain"],
  ["Inspection ce vendredi après-midi"],
  ["Inspection vendredi de 9h à 11h"],
  ["Rappeler dans 3 jours"],
  ["Rappeler dans une heure"],
  ["Rappeler la semaine prochaine"],
  ["Rappeler ce soir"],
  ["Rappeler ce soir à 7h"],
  ["Devis pour vendredi @moi #élevée"],
  ["Devis avant lundi #haute"],
  ["Visite mardi le 17 novembre à 10h"],
  ["Réserver 2h pour Sam"],
  ["Installer 2h30 de câble"],
  ["Chantier du 16 au 20 novembre"],
  ["Chantier du 16 novembre au 4 décembre"],
  ["Congé entre lundi et mercredi"],
  ["Call Dana on friday"],
  ["Call Dana by 5pm"],
  ["Turn the water on tomorrow"],
  ["Drop by friday"],
  ["Meet Dana tomorrow from 9am to 11am"],
  ["Meet Dana tomorrow 2 to 4pm"],
  ["Meet Dana 9 to 5 tomorrow"],
  ["Meet Dana friday 9 to 5"],
  ["Paint the hall 9am tuesday to thursday"],
  ["Paint the hall nov 16 to 20"],
  ["Paint the hall 16 to 20 nov"],
  ["Paint the hall between monday and wednesday"],
  ["Paint the hall today to friday"],
  ["Paint friday nov 20 at 9 am"],
  ["Paint nov 12, 2027"],
  ["Invoice from nov 5 2025"],
  ["Fix the sink at 12 Oak St tomorrow"],
  ["Fix the sink at 12 with Dana"],
  ["Fix sink tomorrow morning"],
  ["Fix sink friday afternoon at 2"],
  ["Fix sink tomorrow evening at 7"],
  ["Fix sink this morning"],
  ["Fix sink the day after tomorrow"],
  ["Fix sink in an hour"],
  ["Fix sink on the 3rd of december"],
  ["Fix sink tonight at 8"],
  ["Fix sink before friday noon"],
  ["Buy a 9 inch pipe"],
  ["Ask Sam about the 2 pm truck"],
  ["Deliver tuesday to Dana"],
  ["Move 3 to 4 pallets"],
  ["Rappeler ce matin", { now: "2026-11-11T12:00:00Z" }],
];

// D332: a short name for a task made from a text.
const TASK_NAME_TEXTS = [
  "Hi, our furnace stopped blowing warm air. Can you come look this week? We're at 22 Elm St. Rita Moreau",
  "Hey there! The sink is leaking again",
  "Can you please come fix my kitchen faucet tomorrow?",
  "Our gate\n  \n\r\nis stuck (again!!)\nPlease, please hurry, thanks",
  `${"\n".repeat(1200)}The tap drips${"!".repeat(300)}`,
  "Hi Sam, this is Rita Moreau from 22 Elm St, our sink is backed up",
  "Hi Sam our sink is backed up and water is on the floor",
  "Hello, I was wondering if you guys do eavestroughs?",
  "I need a quote for painting my deck",
  "Looking to get my driveway sealed before winter. Do you have any openings?",
  "We have no hot water!!",
  "We have a leak under the kitchen sink and it's getting worse, the cabinet is soaked and the floor is starting to lift near the dishwasher",
  "Thanks! See you then",
  "Thank you",
  "Yes",
  "Ok sounds good",
  "Are you available this week?",
  "Are you available this week? Need two outlets moved in the garage",
  "This is urgent! Water is pouring from the ceiling",
  "It's Dana. The gate code is 4417",
  "Good morning, hope you're doing well, I'd like to book a furnace tune-up",
  "My husband will be home at 3",
  "How much to replace a toilet?",
  "Can you come tomorrow?",
  "can someone call me back about the estimate",
  "Please call me when you're on your way",
  "Bonjour, notre fournaise ne chauffe plus. Pouvez-vous passer cette semaine? Nous sommes au 14 rue des Érables. Merci!",
  "Bonjour, j'aimerais avoir une soumission pour peinturer mon balcon svp",
  "Salut Marc, il y a une fuite sous l'évier de la cuisine",
  "Est-ce que vous pouvez réparer mon lave-vaisselle ?",
  "Allo! J'ai besoin d'un électricien pour changer mon panneau",
  "Êtes-vous disponible mardi?",
  "On a plus d'eau chaude",
  "The tile guy never showed up, can you call him",
  "Toilet running nonstop",
  "3 windows to measure at 5 Oak Ave.",
  "Fix the   leak\nunder the sink",
  "   hello  ",
  "",
  "👍",
  "https://example.com/listing/4411",
  "Hi it's Tom, just following up on the quote for the fence",
  "I'm locked out of my house",
  "I'm looking for someone to redo our bathroom",
  "Hey do you guys have time to look at my AC? It's blowing hot air",
  "Would you be able to swing by and check the thermostat? It keeps resetting",
  "Hi. I got your number from Jake Thompson. We need our gutters cleaned before the snow.",
  "The breaker for the kitchen trips every time we run the microwave and the toaster at the same time so we need someone to look at the panel",
  "You guys did our roof last year. There's a shingle loose",
  "Paint colour is Benjamin Moore Simply White",
  "Power is out in half the house",
  "Hi, following up. Any update on my quote?",
  "Need help moving a piano",
  "We want to add 2 pot lights in the living room pls",
  "Mon mari a brisé la poignée de porte",
  "Pouvez-vous me faire une soumission pour repeindre le salon?",
  "Hi there, sink leaks",
  "hi everyone, meeting at 8",
  "HI OUR SINK IS LEAKING PLEASE HELP",
  "Hi, follow up",
  "We have no heat",
  "There's no heat upstairs",
  "I have a question",
  "I love your work, can you do my deck?",
  "hi sam, our sink is leaking",
  "Hi, it's me again",
  "Any chance you could look at my roof this week?",
  "Rita Moreau here, my AC is out",
  "Notre toilette coule sans arrêt\net le plancher est mouillé",
  "C'est urgent! Le sous-sol est inondé",
  "Can you give me a price to redo two bathrooms?\n\nThanks\nMike",
  "Hello?",
  "You there?",
  "How are you? The deck boards are rotten",
  "Hi! Yes that works for me",
  "Can we move Thursday to Friday?",
  "Could we get this done before the 15th",
  "Need to reschedule",
  "I need to reschedule my appointment",
  "Please cancel my appointment",
  "Is the paint included?",
  "J'ai une question",
  "Allo c'est Marie du 14 rue des Érables, la porte du garage ne ferme plus",
  "On aimerait changer nos fenêtres",
  "Je voudrais un prix pour une clôture de 60 pieds",
  "22 Elm St",
  "Left a voicemail earlier, the pump is making a loud noise again",
  "OK thanks. One more thing: the side gate sticks",
  "The upstairs bathroom tap drips all night and the one in the kitchen has started too since last week",
  "Le robinet de la salle de bain coule toute la nuit et j'ai peur que le plancher soit mouillé en dessous",
  "Replace the three ceiling fans upstairs plus the porch light beside the garage door before our party",
  "The patio door won't lock any more but it still slides fine and the handle is loose, could you come by",
  "SupercalifragilisticexpialidociousSupercalifragilisticexpialidociousSupercalifragilisticexpialidociousSupercalifragilisticexpialidocious",
  "Water is coming through the ceiling of the bathroom next to the laundry room 💧💧💧💧 and it will not stop",
  "Hi\u00A0Sam,\u00A0our\u202Fsink leaks a lot",
  "“Our gate is stuck”",
  "- 2 doors to hang",
];

function taskNameVectors() {
  return TASK_NAME_TEXTS.map((text) => {
    const name = taskNameFromText(text);
    return { text, name, more: textSaysMore(text, name) };
  });
}

function quickAddVectors() {
  return QUICK_ADD_INPUTS.map(([line, over = {}]) => {
    const input = {
      now: over.now ?? QUICK_ADD_NOW,
      timeZone: over.timeZone ?? "America/Toronto",
      selfUserId: over.selfUserId ?? QUICK_ADD_MEMBERS[0].userId,
    };
    const r = parseQuickAdd(line, {
      ...input,
      now: new Date(input.now),
      members: QUICK_ADD_MEMBERS,
      labels: QUICK_ADD_LABELS,
    });
    return {
      line,
      ...input,
      members: QUICK_ADD_MEMBERS,
      labels: QUICK_ADD_LABELS,
      title: r.title,
      assignee_user_ids: r.assignees.map((m) => m.userId),
      due_at: r.dueAt,
      due_has_time: r.dueHasTime,
      priority: r.priority,
      label_ids: r.labels.map((l) => l.id),
      understood: r.understood.map((u) => [u.kind, u.text]),
      ignored: r.ignored,
    };
  });
}

// #690: the words that point at a task, a contact or a conversation.
const REFERENCE_INPUTS = [
  "see #T-142, #contact-1A2B3C4D and #conv-abcdef01.",
  "#t-007",
  "#T-1",
  "(#T-1)",
  "a,#T-1 #T-2",
  "a#T-1",
  "##T-1",
  "#T-1x",
  "#T-1234567890",
  "#contact-1a2b3c4",
  "#contact-1a2b3c4d5",
  "#contact-zzzzzzzz",
  "# #urgent #T- #T",
  "",
  "Call back about order #4412 please",
];
const REFERENCE_QUERY_INPUTS = [
  ["hello #", 7],
  ["hello #fur", 10],
  ["#T-14", 5],
  ["hello world", 11],
  ["hello # world", 13],
  ["No4#4", 5],
  ["##", 2],
];

function referenceVectors() {
  return [
    ...REFERENCE_INPUTS.map((text) => ({
      kind: "tokens",
      text,
      tokens: parseReferenceTokens(text).map((t) => ({
        kind: t.kind,
        key: t.key,
        start: t.start,
        end: t.end,
      })),
    })),
    ...REFERENCE_QUERY_INPUTS.map(([text, caret]) => ({
      kind: "query",
      text,
      caret,
      at: referenceQueryAt(text, caret),
    })),
  ];
}

// #721: the carrier's spam verdict. Every production call carries the
// `flag_calls` mode echo, which must never read as a verdict.
const SCREENING_INPUTS = [
  [null, null],
  ["", null],
  ['{"action":"flag_calls","reputation":0,"shaken_stir_attestation":"A"}', null],
  ['{"action":"flag_calls","reputation":null,"shaken_stir_attestation":"C"}', null],
  ["spam_likely", null],
  ["SPAM LIKELY", null],
  ['"spam_likely"', null],
  ['{"action":"flag_calls","result":"spam_likely"}', null],
  ['{"spam_likely":true}', null],
  ['{"spam_likely":false}', null],
  ['{"action":"spam_likely"}', null],
  ["flag_calls", null],
  ["fraud_risk", null],
  ["not json {", null],
  ["[]", null],
  [null, "SPAM LIKELY"],
  [null, "Spam-Likely"],
  [null, "Sam Plumbing"],
];

// #721: the reason each client appends to a missed or voicemail call that
// nobody was rung for. The English is the web catalogue's, so the phones say
// the same words; "rang" has no reason.
const ROUTING_REASON_KEYS = {
  blocked: "callRoutingBlocked",
  line_busy: "callRoutingLineBusy",
  screened: "callRoutingScreened",
  after_hours: "callRoutingAfterHours",
  paused: "callRoutingPaused",
  over_cap: "callRoutingOverCap",
  nobody_reachable: "callRoutingNobodyReachable",
};

/** The English block of misc.ts, read as text: the module imports siblings
 *  without extensions, which Node cannot load directly. */
function miscEnglish(key) {
  const source = readFileSync(
    new URL("../apps/web/src/i18n/sections/misc.ts", import.meta.url),
    "utf8",
  );
  const english = source.slice(
    source.indexOf("export const miscEn"),
    source.indexOf("export const miscFr"),
  );
  const match = new RegExp(String.raw`\n\s*${key}: "([^"]+)"`).exec(english);
  if (!match) throw new Error(`no English for misc.${key}`);
  return match[1];
}

function routingVectors() {
  return CALL_ROUTINGS.map((routing) => ({
    routing,
    reason: routing === "rang" ? null : miscEnglish(ROUTING_REASON_KEYS[routing]),
  }));
}

// #725: null where the outcome already says it (call.ts END_REASON_KEYS).
const END_REASON_KEYS = {
  answered: null,
  left_voicemail: null,
  no_answer: null,
  caller_hung_up: "callEndedCallerHungUp",
  no_answer_in_time: "callEndedNoAnswerInTime",
  declined_by_everyone: "callEndedDeclinedByEveryone",
  nobody_reachable: "callEndedNobodyReachable",
  rejected_blocked: "callEndedRejectedBlocked",
  rejected_over_limit: "callEndedRejectedOverLimit",
  line_paused: "callEndedLinePaused",
  stuck_call_cleaned_up: "callEndedStuckCallCleanedUp",
  intent_expired: "callEndedIntentExpired",
  voicemail_failed: "callEndedVoicemailFailed",
  carrier_refused: "callEndedCarrierRefused",
  placer_hung_up: "callEndedPlacerHungUp",
  customer_hung_up: "callEndedCustomerHungUp",
};

function callEndReasonVectors() {
  return CALL_END_REASONS.map((reason) => ({
    reason,
    words: END_REASON_KEYS[reason] === null ? null : miscEnglish(END_REASON_KEYS[reason]),
  }));
}

/** #748: the one line an owner pastes, as each client builds it for production. */
function widgetSnippetVectors() {
  const key = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
  return [
    [null, null, null],
    ["en", null, null],
    ["fr-CA", null, null],
    ["en", "#2e7d32", null],
    ["en", null, "right"],
    ["fr-CA", "#f57c00", "left"],
  ].map(([locale, color, side]) => ({
    key,
    locale,
    color,
    side,
    snippet: widgetSnippet("https://app.loonext.com", key, locale ?? undefined, color, side),
  }));
}

function screeningVectors() {
  return SCREENING_INPUTS.map(([result, callerName]) => ({
    result,
    callerName,
    spam: callLooksSpam(result, callerName),
  }));
}

// #713: the one tag control's state for a selection, and what choosing it does.
const TAG_SELECTION_INPUTS = [
  [[["a"], ["a", "b"]], "a"],
  [[["a"], ["b"]], "a"],
  [[["b"], []], "a"],
  [[[]], "a"],
  [[["a"]], "a"],
  [null, "a"],
  [[], "a"],
];

function tagSelectionVectors() {
  return TAG_SELECTION_INPUTS.map(([items, tagId]) => {
    const state = tagSelectionState(items, tagId);
    return { items, tagId, state, action: tagToggleAction(state) };
  });
}

// #720: [at, now, zone]. Zones with stable rules only: the local Node and the
// phones may carry different tzdata for places that changed recently.
const NOW = "2026-11-10T20:00:00Z";
const TIMESTAMP_INPUTS = [
  ["2026-11-10T19:59:30Z", NOW, "America/Toronto"],
  ["2026-11-10T20:00:30Z", NOW, "America/Toronto"],
  ["2026-11-10T19:55:00Z", NOW, "America/Toronto"],
  ["2026-11-10T19:01:00Z", NOW, "America/Toronto"],
  ["2026-11-10T18:59:00Z", NOW, "America/Toronto"],
  ["2026-11-10T06:00:00Z", NOW, "America/Toronto"],
  ["2026-11-10T04:00:00Z", NOW, "America/Toronto"],
  ["2026-11-10T04:00:00Z", NOW, "UTC"],
  ["2026-11-10T22:00:00Z", NOW, "America/Toronto"],
  ["2026-11-11T06:00:00Z", NOW, "America/Toronto"],
  ["2026-11-11T06:00:00Z", NOW, "UTC"],
  ["2026-11-07T15:00:00Z", NOW, "America/Toronto"],
  ["2026-11-04T15:00:00Z", NOW, "America/Toronto"],
  ["2026-11-03T15:00:00Z", NOW, "America/Toronto"],
  ["2026-11-13T15:00:00Z", NOW, "America/Toronto"],
  ["2026-11-17T15:00:00Z", NOW, "America/Toronto"],
  ["2026-01-02T15:00:00Z", NOW, "America/Toronto"],
  ["2025-12-31T23:00:00Z", NOW, "America/Toronto"],
  ["2026-01-01T03:00:00Z", NOW, "America/Toronto"],
  ["2026-01-01T03:00:00Z", NOW, "UTC"],
  ["2027-03-01T15:00:00Z", NOW, "America/Toronto"],
  ["2026-11-10T07:00:00Z", "2026-11-10T20:00:00Z", "America/Los_Angeles"],
  ["2026-11-10T07:00:00Z", "2026-11-10T20:00:00Z", "UTC"],
  ["2026-03-08T06:00:00Z", "2026-03-09T15:00:00Z", "America/Toronto"],
  ["2026-12-31T23:00:00Z", "2027-01-01T05:00:00Z", "America/Toronto"],
  ["2026-12-31T23:00:00Z", "2027-01-01T05:00:00Z", "UTC"],
];

function timestampShapeVectors() {
  return TIMESTAMP_INPUTS.map(([at, now, zone]) => ({
    at,
    now,
    zone,
    ...timestampShape(Date.parse(at), Date.parse(now), zone),
  }));
}

const FILES = {
  "segments.json": segmentVectors,
  "nanp.json": nanpVectors,
  "phone-input.json": phoneInputVectors,
  "message-phones.json": messagePhoneVectors,
  "rejections.json": rejectionVectors,
  "avatar-initials.json": avatarInitialsVectors,
  "prepaid-conversion-copy.json": prepaidConversionCopyVectors,
  "last-complete-month.json": lastCompleteMonthVectors,
  "payments.json": paymentVectors,
  "money.json": moneyVectors,
  "quick-add.json": quickAddVectors,
  "task-name.json": taskNameVectors,
  "task-references.json": referenceVectors,
  "call-screening.json": screeningVectors,
  "call-routing.json": routingVectors,
  "call-end-reasons.json": callEndReasonVectors,
  "tag-selection.json": tagSelectionVectors,
  "timestamp-shape.json": timestampShapeVectors,
  "widget-snippet.json": widgetSnippetVectors,
};

const check = process.argv.includes("--check");
let stale = 0;

mkdirSync(OUT_DIR, { recursive: true });
for (const [name, build] of Object.entries(FILES)) {
  const path = join(OUT_DIR, name);
  const body = `${JSON.stringify(build(), null, 2)}\n`;
  if (!check) {
    writeFileSync(path, body);
    console.log(`  wrote ${path} (${build().length} cases)`);
    continue;
  }
  let current;
  try {
    current = readFileSync(path, "utf8");
  } catch {
    current = "";
  }
  // Compared by hash rather than by string so the message says WHICH file,
  // not a thousand lines of diff.
  const same =
    createHash("sha256").update(current).digest("hex") ===
    createHash("sha256").update(body).digest("hex");
  if (!same) {
    stale += 1;
    console.error(
      `  x ${path} is stale. A shared rule changed and the vectors did not.\n` +
        "    Run: node scripts/generate-parity-vectors.mjs\n" +
        "    Then make the Kotlin and Swift implementations agree with it.",
    );
  }
}

if (check) {
  if (stale > 0) {
    console.error(
      `\n${stale} stale vector file(s). #376: a shared rule exists three ` +
        "times, and this is the thing that notices when the copies disagree.\n",
    );
    process.exit(1);
  }
  console.log("Parity vectors are current.");
}
