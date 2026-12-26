import { DEFAULT_LOCALE } from "@loonext/shared";
import { describe, expect, it } from "vitest";

import { makeTranslate } from "@/i18n/translate";
import type {
  PhoneNumberSummary,
  TextEnablement,
  TextEnablementStatus,
} from "@/lib/api/types";

import {
  deriveTextEnableUiState,
  MAX_HOSTED_DOCUMENT_BYTES,
  onlyHostedNumbers,
  textEnableFailedLine,
  validateHostedDocument,
} from "./text-enable-state";

const t = makeTranslate(DEFAULT_LOCALE);

/** Minimal order factory — only the fields the deriver reads matter. */
function order(overrides: Partial<TextEnablement> = {}): TextEnablement {
  return {
    id: "te-1",
    phone_e164: "+16135550100",
    country: "CA",
    status: "pending",
    has_loa: false,
    has_bill: false,
    last_error: null,
    completed_at: null,
    cancelled_at: null,
    created_at: "2026-07-03T12:00:00Z",
    ...overrides,
  };
}

/** Minimal number factory for the partition helpers. */
function number(overrides: Partial<PhoneNumberSummary> = {}): PhoneNumberSummary {
  return {
    id: "num-1",
    status: "active",
    country: "CA",
    number_e164: "+16135550100",
    requested_area_code: "613",
    created_at: "2026-07-03T12:00:00Z",
    source: "provisioned",
    voice_enabled: true,
    ...overrides,
  };
}

describe("deriveTextEnableUiState — one honest status per state", () => {
  it("pending without documents: asks for them, upload form open", () => {
    const ui = deriveTextEnableUiState(order({ status: "pending" }));
    expect(ui.statusLine).toBe(t("settingsMore.hostedStateActionRequired"));
    expect(ui.tone).toBe("warning");
    expect(ui.documentsPending).toBe(true);
    expect(ui.showDocumentsForm).toBe(true);
    expect(ui.canResubmit).toBe(false);
  });

  it("pending with BOTH documents on file: nothing to upload, form hidden", () => {
    const ui = deriveTextEnableUiState(
      order({ status: "pending", has_loa: true, has_bill: true }),
    );
    expect(ui.statusLine).toBe(t("settingsMore.hostedStatePending"));
    expect(ui.tone).toBe("muted");
    expect(ui.documentsPending).toBe(false);
    expect(ui.showDocumentsForm).toBe(false);
  });

  it("action-required: warning tone, upload form open, no resubmit until docs fixed", () => {
    const ui = deriveTextEnableUiState(order({ status: "action-required" }));
    expect(ui.statusLine).toBe(t("settingsMore.hostedStateActionRequired"));
    expect(ui.tone).toBe("warning");
    expect(ui.showDocumentsForm).toBe(true);
    expect(ui.canResubmit).toBe(false);
  });

  it("action-required with both documents on file: resubmit unlocks (docs can still be replaced)", () => {
    const ui = deriveTextEnableUiState(
      order({ status: "action-required", has_loa: true, has_bill: true }),
    );
    expect(ui.canResubmit).toBe(true);
    expect(ui.showDocumentsForm).toBe(true);
  });

  it("in-progress: carrier reviewing — no upload, no resubmit, only the wait", () => {
    const ui = deriveTextEnableUiState(
      order({ status: "in-progress", has_loa: true, has_bill: true }),
    );
    expect(ui.statusLine).toBe(t("settingsMore.hostedStateInProgress"));
    expect(ui.tone).toBe("muted");
    expect(ui.showDocumentsForm).toBe(false);
    expect(ui.canResubmit).toBe(false);
  });

  it("failed: plain words + resubmit + re-upload window", () => {
    const ui = deriveTextEnableUiState(
      order({
        status: "failed",
        has_loa: true,
        has_bill: true,
        last_error: "The bill on file is older than 30 days.",
      }),
    );
    expect(ui.statusLine).toBe(t("settingsMore.hostedStateFailedFallback"));
    expect(ui.tone).toBe("warning");
    expect(ui.canResubmit).toBe(true);
    expect(ui.showDocumentsForm).toBe(true);
  });

  it("failed with no stored reason: calm fallback, never an empty banner", () => {
    for (const lastError of [null, "", "   "]) {
      expect(textEnableFailedLine(lastError)).toBe(
        t("settingsMore.hostedStateFailedFallback"),
      );
    }
    const ui = deriveTextEnableUiState(
      order({ status: "failed", last_error: null }),
    );
    expect(ui.statusLine).toBe(t("settingsMore.hostedStateFailedFallback"));
  });

  it("verification window matches the API gate: only while under review", () => {
    // routes/text-enablement.ts verificationGate — pending / action-required /
    // in-progress only. (Its no-vendor-order-yet half stays server-side.)
    const verifiable: TextEnablementStatus[] = [
      "pending",
      "action-required",
      "in-progress",
    ];
    for (const status of verifiable) {
      expect(deriveTextEnableUiState(order({ status })).canVerify).toBe(true);
    }
    expect(deriveTextEnableUiState(order({ status: "failed" })).canVerify).toBe(
      false,
    );
  });

  it("failed says what the carrier's status means, never the status", () => {
    const lastError =
      "Carrier rejected the hosted-messaging order (Telnyx status: carrier_rejected)";
    const ui = deriveTextEnableUiState(order({ status: "failed", last_error: lastError }));
    expect(ui.statusLine).toContain(t("domain.rejectTextingDocumentsFix"));
    expect(ui.statusLine).not.toContain("carrier_rejected");
    expect(ui.tone).toBe("warning");
  });
});

describe("validateHostedDocument — the PDF-only client gate", () => {
  const pdf = { size: 1024, type: "application/pdf", name: "loa.pdf" };

  it("accepts a normal PDF", () => {
    expect(validateHostedDocument(pdf)).toBeNull();
  });

  it("accepts a .pdf file whose browser type is empty (server defaults to PDF)", () => {
    expect(
      validateHostedDocument({ size: 1024, type: "", name: "Bill.PDF" }),
    ).toBeNull();
  });

  it("rejects empty and oversized files at the carrier's 5 MB hosted cap", () => {
    // The API's MAX_DOCUMENT_BYTES (routes/text-enablement.ts) — 5 MB,
    // stricter than porting's 10 MB.
    expect(MAX_HOSTED_DOCUMENT_BYTES).toBe(5 * 1024 * 1024);
    expect(validateHostedDocument({ ...pdf, size: 0 })).toMatch(/under 5 MB/);
    expect(
      validateHostedDocument({ ...pdf, size: MAX_HOSTED_DOCUMENT_BYTES + 1 }),
    ).toMatch(/under 5 MB/);
    expect(
      validateHostedDocument({ ...pdf, size: MAX_HOSTED_DOCUMENT_BYTES }),
    ).toBeNull();
  });

  it("rejects non-PDF types the porting form would accept (hosted is stricter)", () => {
    expect(
      validateHostedDocument({ size: 1024, type: "image/png", name: "loa.png" }),
    ).toMatch(/only PDF/);
    expect(
      validateHostedDocument({ size: 1024, type: "", name: "loa.png" }),
    ).toMatch(/only PDF/);
  });
});

describe("onlyHostedNumbers — the missed-calls caveat predicate", () => {
  const hosted = number({
    id: "num-h",
    source: "hosted",
    voice_enabled: false,
  });

  it("true when every live number is hosted", () => {
    expect(onlyHostedNumbers([hosted])).toBe(true);
  });

  it("false once any Loonext-carried number exists", () => {
    expect(onlyHostedNumbers([hosted, number()])).toBe(false);
    expect(
      onlyHostedNumbers([hosted, number({ id: "num-p", source: "ported" })]),
    ).toBe(false);
  });

  it("false with no numbers at all (nothing to caveat)", () => {
    expect(onlyHostedNumbers([])).toBe(false);
  });

  it("ignores released rows on both sides of the test", () => {
    // A released provisioned number doesn't rescue the caveat…
    expect(
      onlyHostedNumbers([hosted, number({ status: "released" })]),
    ).toBe(true);
    // …and a company whose only rows are released shows no caveat.
    expect(
      onlyHostedNumbers([{ ...hosted, status: "released" }]),
    ).toBe(false);
  });
});
