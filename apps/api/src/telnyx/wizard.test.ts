import { MESSAGE_AUTOMATIONS } from "@loonext/shared";
import type { MessageAutomation } from "@loonext/shared";
import { describe, expect, it } from "vitest";

import { brandDraftSchema, buildCampaignContent, buildCampaignContentUpdate, buildReviewSample, refuseWrongBrandDetails, REVIEW_SAMPLE_LINK, TCR_UPDATE_SAMPLE_MAX_LENGTH } from './wizard';
import type { CampaignDraft } from './wizard';

/**
 * The campaign content builders' Telnyx-schema guarantees. The create path
 * (`POST /v2/10dlc/campaignBuilder`) allows 1024-char samples and accepts
 * `description`/`embeddedLink`; the UPDATE path (`UpdateCampaignRequest` on
 * `PUT /v2/10dlc/campaign/{id}`) caps every sampleN at 255 and accepts ONLY
 * resellerId / sample1..5 / messageFlow / helpMessage / autoRenewal / webhook
 * URLs — anything longer or wider 422s the Step 0c migration forever.
 */

const DRAFT: CampaignDraft = {
  messageFlow:
    "Customers text our business number first, or ask us in person / by phone to text them.",
  sample1:
    "Hi, this is Acme Plumbing — we can come Tuesday at 3pm, does that work for you?",
  sample2:
    "Your appointment is confirmed for tomorrow at 9am. Reply STOP to opt out.",
};

const AUTOMATION_SAMPLES = {
  away_reply: "sample5",
  help_reply: "sample5",
  off_ramp: "sample5",
  emergency_ack: "sample5",
  missed_call_text: "sample5",
  job_rating: "sample3",
  reminder: "sample4",
  quote_reminder: "sample4",
  front_desk: "sample5",
} satisfies Record<MessageAutomation, "sample3" | "sample4" | "sample5">;

describe("a brand draft", () => {
  const draft = {
    displayName: "Harbour Painting",
    email: "jo@example.test",
    phone: "512-555-0100",
    street: "1 Main St",
    city: "Austin",
    postalCode: "78701",
    companyName: "Harbour Painting LLC",
    ein: "12-3456789",
  };

  it.each([
    ["US", "Texas", "TX"],
    ["US", " tx ", "TX"],
    ["US", "New Hampshire", "NH"],
    ["CA", "Québec", "QC"],
    ["CA", "Colombie-Britannique", "BC"],
    ["CA", "Newfoundland and Labrador", "NL"],
  ])("sends carriers the postal code when somebody in %s types %s", (country, state, code) => {
    expect(brandDraftSchema.parse({ ...draft, country, state })).toMatchObject({ state: code });
  });

  it("keeps a place it doesn't know as typed", () => {
    expect(brandDraftSchema.parse({ ...draft, country: "US", state: "Somewhere" })).toMatchObject({ state: "Somewhere" });
  });

  it("writes every detail the way the registry takes it", () => {
    const long = "Rivera Plumbing, Heating & Air Conditioning of Newmarket ".repeat(3);
    expect(
      brandDraftSchema.parse({
        ...draft,
        country: "US",
        state: "TX",
        displayName: long,
        companyName: long,
        ein: "123456789",
        phone: "(512) 555-0100",
        postalCode: "78701-1234",
        website: `https://example.test/${"a".repeat(120)}`,
      }),
    ).toEqual({
      ...draft,
      country: "US",
      state: "TX",
      vertical: "PROFESSIONAL",
      displayName: long.slice(0, 100).trim(),
      companyName: long.slice(0, 100).trim(),
      ein: "12-3456789",
      phone: "+15125550100",
      postalCode: "78701",
    });
    expect(
      brandDraftSchema.parse({ ...draft, country: "CA", state: "ON", ein: "12345 6789 RT 0001", postalCode: "l3y1a1" }),
    ).toMatchObject({ ein: "123456789", postalCode: "L3Y 1A1" });
  });

  it.each([
    ["US", { ein: "1234-ABCD" }, "registrationEin"],
    ["CA", { state: "ON", postalCode: "L3Y 1A1", ein: "1234" }, "registrationBusinessNumber"],
    ["US", { phone: "555-555-0100" }, "registrationPhone"],
    ["US", { state: "Somewhere" }, "registrationRegion"],
    ["US", { postalCode: "7870" }, "registrationZip"],
    ["CA", { state: "ON", postalCode: "78701" }, "registrationPostalCode"],
  ])("refuses a detail carriers in the %s would turn down: %o", (country, wrong, key) => {
    const saved = brandDraftSchema.parse({ ...draft, state: "TX", country, ...wrong });
    expect(() => refuseWrongBrandDetails(saved)).toThrow(
      expect.objectContaining({ code: "validation_failed", reference: { key: `apiRefusals.${key}` } }),
    );
  });

  it("takes right details", () => {
    expect(() => refuseWrongBrandDetails(brandDraftSchema.parse({ ...draft, country: "US", state: "TX" }))).not.toThrow();
  });
});

describe(buildReviewSample, () => {
  it("embeds the business name and the review deep link", () => {
    const sample = buildReviewSample("Acme Plumbing");
    expect(sample).toBe(
      `Thanks for choosing Acme Plumbing! A quick Google review means a lot: ${ 
        REVIEW_SAMPLE_LINK}`,
    );
    expect(sample.length).toBeLessThanOrEqual(TCR_UPDATE_SAMPLE_MAX_LENGTH);
  });

  it("never exceeds 255 chars — the name is truncated, the link never is", () => {
    // displayName allows up to 255 chars; fixed copy + link + a max-length
    // name would blow the update schema's cap without truncation.
    const longName = "Very Long Business Name ".repeat(11).trim(); // 263 chars
    expect(longName.length).toBeGreaterThan(TCR_UPDATE_SAMPLE_MAX_LENGTH);

    const sample = buildReviewSample(longName);
    expect(sample.length).toBeLessThanOrEqual(TCR_UPDATE_SAMPLE_MAX_LENGTH);
    expect(sample.startsWith("Thanks for choosing ")).toBe(true);
    // The enforceable part — the declared review link — survives intact.
    expect(sample.endsWith(REVIEW_SAMPLE_LINK)).toBe(true);
  });
});

describe("buildCampaignContentUpdate — UpdateCampaignRequest-safe block", () => {
  it("contains ONLY the sample fields (description/embeddedLink are create-only)", () => {
    const body = buildCampaignContentUpdate({
      campaign: DRAFT,
      businessName: "Acme Plumbing",
    });
    expect(Object.keys(body).toSorted()).toEqual(["sample1", "sample2", "sample3"]);
    expect(body.sample1).toBe(DRAFT.sample1);
    expect(body.sample2).toBe(DRAFT.sample2);
    expect(body.sample3).toBe(buildReviewSample("Acme Plumbing"));
  });

  it("clamps 1024-char create-path samples to the update schema's 255 cap", () => {
    const long = "x".repeat(1024);
    const body = buildCampaignContentUpdate({
      campaign: { ...DRAFT, sample1: long, sample2: long },
      businessName: "Acme Plumbing",
    }) as Record<string, string>;
    expect(body.sample1).toBe(long.slice(0, TCR_UPDATE_SAMPLE_MAX_LENGTH));
    expect(body.sample1).toHaveLength(TCR_UPDATE_SAMPLE_MAX_LENGTH);
    expect(body.sample2).toHaveLength(TCR_UPDATE_SAMPLE_MAX_LENGTH);
    expect(body.sample3.length).toBeLessThanOrEqual(
      TCR_UPDATE_SAMPLE_MAX_LENGTH,
    );
  });
});

describe("buildCampaignContent — create-path block", () => {
  it("keeps the full-length samples plus the create-only description", () => {
    const long = "y".repeat(1024);
    const body = buildCampaignContent({
      campaign: { ...DRAFT, sample1: long },
      businessName: "Acme Plumbing",
    }) as Record<string, string>;
    expect(body.sample1).toBe(long); // create path allows 1024
    expect(body.messageFlow).toBe(DRAFT.messageFlow);
    expect(body.description).toContain("post-service ratings and review requests");
    expect(body.sample4).toContain("Acme Plumbing: A reminder");
    expect(body.sample5).toContain("Acme Plumbing: We missed your call");
    // sample3 rides both create and update payloads → always ≤255.
    expect(body.sample3).toBe(buildReviewSample("Acme Plumbing"));
    expect(body.sample3.length).toBeLessThanOrEqual(
      TCR_UPDATE_SAMPLE_MAX_LENGTH,
    );
  });

  it("registers a sample for each message automation", () => {
    const businessName = "Acme Plumbing";
    const body = buildCampaignContent({ campaign: DRAFT, businessName });

    for (const automation of MESSAGE_AUTOMATIONS) {
      expect(body[AUTOMATION_SAMPLES[automation]], automation).toContain(businessName);
    }
  });
});
