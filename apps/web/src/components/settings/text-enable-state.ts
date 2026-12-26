import { DEFAULT_LOCALE, explainTextingFailure } from "@loonext/shared";

import { makeTranslate } from '@/i18n/translate';
import type { Translate } from '@/i18n/translate';
import type { PhoneNumberSummary, TextEnablement } from "@/lib/api/types";

/**
 * #228: English is the DEFAULT, not the only option.
 *
 * Every sentence below is asserted by `text-enable-state.test.ts`, which runs
 * with no provider — that is the point of the copy living in a pure module. The
 * card passes the reader's own `t`, so a French owner reads French.
 */
const EN = makeTranslate(DEFAULT_LOCALE);

/**
 * Keep-your-number text-enablement UI state + copy (FEATURE-GAPS voice wave,
 * path B). Pure so the whole state table is unit-testable; the Settings
 * landline row renders from it (mirrors `porting/port-ui-state.ts`).
 *
 * Honest states only: a hosted-SMS order is carrier-reviewed for a few
 * business days and there is NO real progress signal between 'pending' and
 * 'completed' — so the row shows one plain status sentence per state, never
 * an invented percentage or a fake stepper. A 'failed' order says
 * why and what to do; while under review (pending / action-required /
 * in-progress) the optional number-ownership verification step applies
 * (`canVerify` — POST /:id/verification-codes + /verify).
 */

/** Why it failed and what to do. What the order recorded is for us, never shown. */
export function textEnableFailedLine(
  lastError: string | null,
  t: Translate = EN,
): string {
  const known = explainTextingFailure(lastError);
  return known
    ? `${t(known.whatKey)} ${t(known.fixKey)}`
    : t("settingsMore.hostedStateFailedFallback");
}

export interface TextEnableUiState {
  /** The one plain status sentence for the landline. */
  statusLine: string;
  /** Banner tint: quiet stone, or a warning when there is something to do. */
  tone: "muted" | "warning";
  /** Whether the LOA and/or bill still need uploading. */
  documentsPending: boolean;
  /** Whether the upload form applies right now (the API's upload window). */
  showDocumentsForm: boolean;
  /** Whether resubmit applies (failed, or action-required with docs on file). */
  canResubmit: boolean;
  /**
   * Whether the number-ownership verification step applies — the API's
   * verificationGate window (pending / action-required / in-progress). The
   * vendor-order-exists half of that gate stays server-side (vendor ids never
   * reach the client); a too-early request surfaces the API's 409 sentence.
   */
  canVerify: boolean;
}

/**
 * Fold an open order into what its row opens (one honest sentence per status). A
 * finished or cancelled order has none (`isLandlineOrderOpen`).
 */
export function deriveTextEnableUiState(
  order: TextEnablement,
  t: Translate = EN,
): TextEnableUiState {
  const { status } = order;
  const documentsPending = !order.has_loa || !order.has_bill;
  // The server's upload window: before the carrier review starts, or after it
  // rejects (routes/text-enablement.ts documentsUploadable). While pending
  // with both docs on file there is nothing to upload, so the form hides.
  const uploadable =
    status === "pending" || status === "action-required" || status === "failed";
  const showDocumentsForm =
    uploadable && (documentsPending || status !== "pending");

  // The carrier starts only once both papers are there.
  const needsPapers = status === "action-required" || (status === "pending" && documentsPending);

  let statusLine;
  if (needsPapers) {
    statusLine = t("settingsMore.hostedStateActionRequired");
  } else if (status === "pending") {
    statusLine = t("settingsMore.hostedStatePending");
  } else if (status === "failed") {
    statusLine = textEnableFailedLine(order.last_error, t);
  } else {
    statusLine = t("settingsMore.hostedStateInProgress");
  }

  return {
    statusLine,
    tone: status === "failed" || needsPapers ? "warning" : "muted",
    documentsPending,
    showDocumentsForm,
    // The API allows resubmit from failed OR action-required; from
    // action-required it only helps once the missing documents are on file.
    canResubmit:
      status === "failed" || (status === "action-required" && !documentsPending),
    // Mirrors the API's verification window exactly: an order under (or
    // heading into) carrier review can still prove number ownership.
    canVerify:
      status === "pending" ||
      status === "action-required" ||
      status === "in-progress",
  };
}

// ---------------------------------------------------------------------------
// Document validation (the client gate before the multipart PUT)
// ---------------------------------------------------------------------------

// Mirrors the route's MAX_DOCUMENT_BYTES: 5 MB, the Telnyx hosted-SMS per-file
// limit (STRICTER than porting's 10 MB — the file_upload action rejects more).
export const MAX_HOSTED_DOCUMENT_BYTES = 5 * 1024 * 1024;

/**
 * Client-side check mirroring the documents route: non-empty, under 5 MB
 * (the carrier's hosted-SMS file limit), and PDF ONLY (the carrier's
 * hosted-SMS file action accepts nothing else). Structural param so tests
 * never need a real File. Returns the error sentence, or null when the file
 * is acceptable.
 */
export function validateHostedDocument(
  file: {
    size: number;
    type: string;
    name: string;
  },
  t: Translate = EN,
): string | null {
  if (file.size === 0 || file.size > MAX_HOSTED_DOCUMENT_BYTES) {
    return t("settingsMore.hostedDocSizeError");
  }
  const isPdf =
    file.type === "application/pdf" ||
    (file.type === "" && file.name.toLowerCase().endsWith(".pdf"));
  if (!isPdf) {
    return t("settingsMore.hostedDocTypeError");
  }
  return null;
}

// ---------------------------------------------------------------------------
// Landlines among the company's numbers
// ---------------------------------------------------------------------------

/**
 * True when the company holds numbers and every live one is hosted — i.e.
 * every call still rings the owner's existing carrier, so missed-call
 * text-back has nothing to observe. Drives the one quiet caveat line on
 * Settings → Calling and on the missed-call text. Released rows don't count
 * either way.
 */
export function onlyHostedNumbers(
  numbers: readonly PhoneNumberSummary[],
): boolean {
  const live = numbers.filter((n) => n.status !== "released");
  return live.length > 0 && live.every((n) => n.source === "hosted");
}
