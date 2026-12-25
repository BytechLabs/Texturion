import { describe, expect, it } from "vitest";

import { needsYou } from "./needs-you";

const NUMBER = "+14155550123";
const calm = {
  owesRegistration: true,
  brand: { status: "approved", sole_proprietor: false },
  campaign: { status: "approved", data: {} },
  numbers: [],
  transfers: [],
  enablements: [],
};
const transfer = {
  phone_e164: NUMBER,
  status: "draft",
  telnyx_loa_document_id: "loa",
  telnyx_invoice_document_id: "bill",
};

describe(needsYou, () => {
  it("says nothing when nothing waits on them", () => {
    expect(needsYou(calm)).toBeNull();
    expect(needsYou({ ...calm, brand: { status: "pending", sole_proprietor: false }, campaign: null })).toBeNull();
    expect(needsYou({ ...calm, transfers: [transfer] })).toBeNull();
  });

  it("asks for the registration first, because it stops every US text", () => {
    const rejected = { ...calm, campaign: { status: "rejected" }, transfers: [{ ...transfer, status: "exception" }] };
    expect(needsYou(rejected)).toEqual({ kind: "registration_rejected", number: null });
    expect(needsYou({ ...rejected, owesRegistration: false })).toEqual({ kind: "transfer_rejected", number: NUMBER });
    expect(needsYou({ ...calm, campaign: { status: "suspended" } })?.kind).toBe("registration_suspended");
  });

  it("asks a one-person business for the code it was texted", () => {
    const brand = { status: "pending", sole_proprietor: true };
    expect(needsYou({ ...calm, brand, campaign: { status: "draft" } })?.kind).toBe("registration_code");
  });

  it("asks for a transfer's missing papers", () => {
    const missing = { ...transfer, telnyx_invoice_document_id: null };
    expect(needsYou({ ...calm, transfers: [missing] })).toEqual({ kind: "transfer_documents", number: NUMBER });
  });

  it("points at a number we could not turn texting on for", () => {
    expect(needsYou({ ...calm, enablements: [{ phone_e164: NUMBER, status: "failed" }] })?.kind).toBe("texting_failed");
  });

  it("asks for a number the old provider still holds, and never for one of ours", () => {
    const campaign = { status: "approved", data: { numberAssignments: { [NUMBER]: "failed" } } };
    const numbers = [{ source: "ported", status: "active", number_e164: NUMBER }];
    expect(needsYou({ ...calm, campaign, numbers })).toEqual({ kind: "transfer_campaign", number: NUMBER });
    expect(needsYou({ ...calm, campaign, numbers: [{ ...numbers[0], source: "provisioned" }] })).toBeNull();
  });
});
