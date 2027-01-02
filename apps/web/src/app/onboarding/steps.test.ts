import { describe, expect, it } from "vitest";

import type { RegistrationRow, SubscriptionStatus } from "@/lib/api/types";

import { brandRowComplete, campaignRowComplete, hasPaid, owesUsRegistration, pathForLocation, previousStepHref, resolveOnboardingLocation, setupComplete, stepAllowed, stepProgress } from './steps';
import type { OnboardingDraft, OnboardingSnapshot, WizardStep } from './steps';

// ---------------------------------------------------------------------------
// Factories
// ---------------------------------------------------------------------------

function row(overrides: Partial<RegistrationRow> = {}): RegistrationRow {
  return {
    id: "reg-1",
    kind: "brand",
    status: "draft",
    sole_proprietor: false,
    rejection_reason: null,
    submission_count: 0,
    submitted_at: null,
    approved_at: null,
    rejected_at: null,
    deactivated_at: null,
    ...overrides,
  };
}

const COMPLETE_BRAND_DATA = {
  displayName: "Mike's Plumbing",
  email: "mike@example.com",
  phone: "(416) 555-0182",
  vertical: "PROFESSIONAL",
  street: "1 Main St",
  city: "Toronto",
  state: "ON",
  postalCode: "M1M 1M1",
  country: "CA",
  companyName: "Mike's Plumbing Inc.",
  ein: "123456789",
  website: "https://mikesplumbing.com",
};

const COMPLETE_CAMPAIGN_DATA = {
  messageFlow:
    "Customers text our business number first, or ask us in person / by phone to text them.",
  sample1: "Hi, it's Mike — we can fit you in tomorrow at 9am.",
  sample2: "Your quote is ready: $180 for the full job.",
};

interface SnapshotOptions {
  company?: {
    country?: "US" | "CA";
    usTexting?: boolean;
    status?: SubscriptionStatus;
    numbers?: { status: string }[];
    campaign?: Partial<RegistrationRow> | null;
  } | null;
  brand?: Partial<RegistrationRow> | null;
  campaign?: Partial<RegistrationRow> | null;
  canManageRegistration?: boolean;
  draft?: OnboardingDraft;
}

function snapshot(options: SnapshotOptions = {}): OnboardingSnapshot {
  const brand =
    options.brand === undefined || options.brand === null
      ? null
      : row({ kind: "brand", ...options.brand });
  const campaign =
    options.campaign === undefined || options.campaign === null
      ? null
      : row({ kind: "campaign", ...options.campaign });
  const c = options.company;
  return {
    company:
      c === null || c === undefined
        ? null
        : {
            country: c.country ?? "US",
            us_texting_enabled: c.usTexting ?? true,
            subscription_status: c.status ?? "incomplete",
            numbers: c.numbers ?? [],
            registration: {
              brand,
              campaign:
                c.campaign === undefined
                  ? campaign
                  : (c.campaign === null
                    ? null
                    : row({ kind: "campaign", ...c.campaign })),
            },
          },
    registration:
      options.brand === undefined && options.campaign === undefined
        ? null
        : { brand, campaign },
    canManageRegistration: options.canManageRegistration ?? true,
    draft: options.draft ?? {},
  };
}

const WIZARD_STEPS: readonly WizardStep[] = ["name", "number", "plan", "business", "texting"];

const COMPLETE_DRAFT: OnboardingDraft = {
  name: "Mike's Plumbing",
  areaCode: "212",
};

// ---------------------------------------------------------------------------
// owed-registration + completeness mirrors
// ---------------------------------------------------------------------------

describe(owesUsRegistration, () => {
  it("US companies always owe", () => {
    expect(
      owesUsRegistration({ country: "US", us_texting_enabled: true }),
    ).toBe(true);
  });

  it("CA owes only with US texting on", () => {
    expect(
      owesUsRegistration({ country: "CA", us_texting_enabled: true }),
    ).toBe(true);
    expect(
      owesUsRegistration({ country: "CA", us_texting_enabled: false }),
    ).toBe(false);
  });
});

describe("brandRowComplete / campaignRowComplete", () => {
  it("missing row or draft without data is incomplete", () => {
    expect(brandRowComplete(null)).toBe(false);
    expect(brandRowComplete(row())).toBe(false);
    expect(campaignRowComplete(row({ kind: "campaign" }))).toBe(false);
  });

  it("draft/rejected rows are complete only with every canonical key", () => {
    expect(brandRowComplete(row({ data: COMPLETE_BRAND_DATA }))).toBe(true);
    expect(
      brandRowComplete(
        row({ status: "rejected", data: COMPLETE_BRAND_DATA }),
      ),
    ).toBe(true);
    const missingEin: Record<string, unknown> = { ...COMPLETE_BRAND_DATA };
    delete missingEin.ein;
    expect(brandRowComplete(row({ data: missingEin }))).toBe(false);
  });

  it("sole-prop drafts require the person fields instead of companyName", () => {
    const soleData: Record<string, unknown> = {
      ...COMPLETE_BRAND_DATA,
      firstName: "Mike",
      lastName: "Rivera",
      mobilePhone: "+14165550182",
    };
    delete soleData.companyName;
    delete soleData.ein;
    delete soleData.website;
    expect(
      brandRowComplete(row({ sole_proprietor: true, data: soleData })),
    ).toBe(true);
    const noMobile: Record<string, unknown> = { ...soleData };
    delete noMobile.mobilePhone;
    expect(
      brandRowComplete(row({ sole_proprietor: true, data: noMobile })),
    ).toBe(false);
  });

  it("submitted rows count as complete without data", () => {
    for (const status of ["submitted", "pending", "approved", "suspended"] as const) {
      expect(brandRowComplete(row({ status }))).toBe(true);
      expect(campaignRowComplete(row({ kind: "campaign", status }))).toBe(true);
    }
  });

  it("campaign completeness keys on messageFlow + both samples", () => {
    expect(
      campaignRowComplete(
        row({ kind: "campaign", data: COMPLETE_CAMPAIGN_DATA }),
      ),
    ).toBe(true);
    const partial: Record<string, unknown> = { ...COMPLETE_CAMPAIGN_DATA };
    delete partial.sample2;
    expect(campaignRowComplete(row({ kind: "campaign", data: partial }))).toBe(
      false,
    );
  });
});

// ---------------------------------------------------------------------------
// Resume routing — every phase of SPEC §4.1 maps to one surface
// ---------------------------------------------------------------------------

describe(resolveOnboardingLocation, () => {
  it("fresh account → name step", () => {
    expect(resolveOnboardingLocation(snapshot({ company: null }))).toEqual({
      kind: "step",
      step: "name",
    });
  });

  it("name saved locally → number step", () => {
    expect(
      resolveOnboardingLocation(
        snapshot({ company: null, draft: { name: "Mike's" } }),
      ),
    ).toEqual({ kind: "step", step: "number" });
  });

  it("resumes older pre-workspace drafts at the number step", () => {
    expect(
      resolveOnboardingLocation(snapshot({ draft: COMPLETE_DRAFT })),
    ).toEqual({ kind: "step", step: "number" });
  });

  it("CA-no-US draft without a company → back to the number step (company is created there)", () => {
    expect(
      resolveOnboardingLocation(
        snapshot({
          company: null,
          draft: { name: "Mike's", areaCode: "416" },
        }),
      ),
    ).toEqual({ kind: "step", step: "number" });
  });

  it("opens checkout when the campaign is complete and the brand is missing", () => {
    expect(
      resolveOnboardingLocation(snapshot({
        company: {},
        campaign: { data: COMPLETE_CAMPAIGN_DATA },
      })),
    ).toEqual({ kind: "step", step: "plan" });
  });

  it("opens checkout with no registration drafts", () => {
    expect(resolveOnboardingLocation(snapshot({ company: {} })))
      .toEqual({ kind: "step", step: "plan" });
  });

  it("paid, brand complete but campaign missing → texting step", () => {
    expect(
      resolveOnboardingLocation(
        snapshot({
          company: { status: "active" },
          brand: { data: COMPLETE_BRAND_DATA },
          campaign: null,
        }),
      ),
    ).toEqual({ kind: "step", step: "texting" });
  });

  it("both drafts complete pre-checkout → plan step", () => {
    expect(
      resolveOnboardingLocation(
        snapshot({
          company: {},
          brand: { data: COMPLETE_BRAND_DATA },
          campaign: { kind: "campaign", data: COMPLETE_CAMPAIGN_DATA },
        }),
      ),
    ).toEqual({ kind: "step", step: "plan" });
  });

  it("CA company with US texting off → straight to plan (wizard skipped)", () => {
    expect(
      resolveOnboardingLocation(
        snapshot({ company: { country: "CA", usTexting: false } }),
      ),
    ).toEqual({ kind: "step", step: "plan" });
  });

  it("resumes a paid signup at business when its campaign is ready", () => {
    expect(resolveOnboardingLocation(snapshot({
      company: { status: "active" },
      campaign: { data: COMPLETE_CAMPAIGN_DATA },
    }))).toEqual({ kind: "step", step: "business" });
  });

  it("leaves teammates on the setup checklist when the owner needs to enter details", () => {
    const state = snapshot({
      company: { status: "active" },
      campaign: { data: COMPLETE_CAMPAIGN_DATA },
      canManageRegistration: false,
    });
    expect(resolveOnboardingLocation(state)).toEqual({ kind: "setting-up" });
    expect(stepAllowed("business", state)).toBe(false);
  });

  it("starts a paid signup without drafts at business", () => {
    expect(resolveOnboardingLocation(snapshot({
      company: { status: "active" },
    }))).toEqual({ kind: "step", step: "business" });
  });

  it("canceled subscription resumes at the plan step (resubscribe)", () => {
    expect(
      resolveOnboardingLocation(
        snapshot({
          company: { status: "canceled" },
          brand: { status: "approved" },
          campaign: { kind: "campaign", status: "approved" },
        }),
      ),
    ).toEqual({ kind: "step", step: "plan" });
  });

  it("resumes an incomplete rejected registration before resubscribing", () => {
    const company = { status: "canceled" as const };
    const needsBrand = snapshot({ company, brand: { status: "rejected", data: {} } });
    const needsCampaign = snapshot({ company, campaign: { status: "rejected", data: {} } });
    expect(resolveOnboardingLocation(needsBrand)).toEqual({ kind: "step", step: "business" });
    expect(resolveOnboardingLocation(needsCampaign)).toEqual({ kind: "step", step: "texting" });
    expect(stepAllowed("plan", needsBrand)).toBe(false);
    expect(stepAllowed("plan", needsCampaign)).toBe(false);
  });

  it("paid + number provisioning → setting-up", () => {
    expect(
      resolveOnboardingLocation(
        snapshot({
          company: {
            status: "active",
            numbers: [{ status: "provisioning" }],
          },
          brand: { status: "submitted" },
          campaign: { kind: "campaign", status: "submitted" },
        }),
      ),
    ).toEqual({ kind: "setting-up" });
  });

  it("paid US, number active, campaign still pending → setting-up", () => {
    expect(
      resolveOnboardingLocation(
        snapshot({
          company: {
            status: "active",
            numbers: [{ status: "active" }],
            campaign: { status: "pending" },
          },
          brand: { status: "approved" },
          campaign: { kind: "campaign", status: "pending" },
        }),
      ),
    ).toEqual({ kind: "setting-up" });
  });

  it("paid US, number active, campaign approved → inbox", () => {
    expect(
      resolveOnboardingLocation(
        snapshot({
          company: {
            status: "active",
            numbers: [{ status: "active" }],
            campaign: { status: "approved" },
          },
          brand: { status: "approved" },
          campaign: { kind: "campaign", status: "approved" },
        }),
      ),
    ).toEqual({ kind: "inbox" });
  });

  it("paid CA-only with an active number → inbox (no registration wait)", () => {
    expect(
      resolveOnboardingLocation(
        snapshot({
          company: {
            country: "CA",
            usTexting: false,
            status: "active",
            numbers: [{ status: "active" }],
            campaign: null,
          },
        }),
      ),
    ).toEqual({ kind: "inbox" });
  });

  it("deactivated campaign (post-grace resubscribe) keeps setting-up honest", () => {
    expect(
      resolveOnboardingLocation(
        snapshot({
          company: {
            status: "active",
            numbers: [{ status: "active" }],
            campaign: { status: "approved", deactivated_at: "2026-06-01T00:00:00Z" },
          },
        }),
      ),
    ).toEqual({ kind: "setting-up" });
  });
});

// ---------------------------------------------------------------------------
// Step gating
// ---------------------------------------------------------------------------

describe(stepAllowed, () => {
  it("name locks at creation; number stays editable until checkout (#79)", () => {
    const before = snapshot({ company: null, draft: { name: "Mike's Plumbing" } });
    expect(stepAllowed("name", before)).toBe(true);
    expect(stepAllowed("number", before)).toBe(true);
    expect(stepAllowed("number", snapshot({ company: null }))).toBe(false);
    // Company exists but unpaid: the workspace name is fixed at creation, but the
    // number/country step stays open so a wrong-country pick can be switched (#79).
    const unpaid = snapshot({ company: {} });
    expect(stepAllowed("name", unpaid)).toBe(false);
    expect(stepAllowed("number", unpaid)).toBe(true);
    // Once paid, provisioning has begun and the number step locks too.
    const paid = snapshot({ company: { status: "active" } });
    expect(stepAllowed("number", paid)).toBe(false);
    // 'incomplete_expired' never checked out → still editable; 'canceled' already
    // ordered its number (server 409s the edit) → locks like a paid company.
    expect(
      stepAllowed("number", snapshot({ company: { status: "incomplete_expired" } })),
    ).toBe(true);
    expect(
      stepAllowed("number", snapshot({ company: { status: "canceled" } })),
    ).toBe(false);
  });

  it("business opens only after checkout", () => {
    expect(stepAllowed("business", snapshot({ company: null }))).toBe(false);
    expect(
      stepAllowed(
        "business",
        snapshot({ company: null, draft: COMPLETE_DRAFT }),
      ),
    ).toBe(false);
    const campaign = { data: COMPLETE_CAMPAIGN_DATA };
    expect(stepAllowed("business", snapshot({ company: {}, campaign }))).toBe(false);
    expect(stepAllowed("business", snapshot({ company: { status: "active" }, campaign }))).toBe(true);
  });

  it("skips registration for CA-only companies and closes checkout after payment", () => {
    const caOnly = snapshot({ company: { country: "CA", usTexting: false } });
    expect(stepAllowed("business", caOnly)).toBe(false);
    expect(stepAllowed("texting", caOnly)).toBe(false);
    expect(stepAllowed("plan", caOnly)).toBe(true);

    const paid = snapshot({ company: { country: "CA", usTexting: false, status: "active" } });
    expect(stepAllowed("business", paid)).toBe(false);
    expect(stepAllowed("texting", paid)).toBe(false);
    expect(stepAllowed("plan", paid)).toBe(false);
  });

  it("lets an owner go back to the business details until they are sent", () => {
    const paid = { status: "active" } as const;
    const typed = { data: COMPLETE_BRAND_DATA };
    expect(stepAllowed("business", snapshot({ company: paid, brand: typed }))).toBe(true);
    expect(stepAllowed("texting", snapshot({ company: paid, brand: typed }))).toBe(true);
    expect(stepAllowed("business", snapshot({ company: paid, brand: { ...typed, status: "submitted" } }))).toBe(false);
  });

  it("allows checkout and keeps both registration steps locked before payment", () => {
    const unpaid = snapshot({ company: {} });
    expect(stepAllowed("plan", unpaid)).toBe(true);
    expect(stepAllowed("business", unpaid)).toBe(false);
    expect(stepAllowed("texting", unpaid)).toBe(false);

    const paid = snapshot({ company: { status: "active" } });
    expect(stepAllowed("business", paid)).toBe(true);
    expect(stepAllowed("texting", paid)).toBe(false);
    expect(stepAllowed("plan", paid)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Dots, helpers, paths
// ---------------------------------------------------------------------------

describe(stepProgress, () => {
  it("counts to three before payment, and to four after it", () => {
    expect(stepProgress("name")).toEqual({ index: 1, total: 3 });
    expect(stepProgress("plan")).toEqual({ index: 3, total: 3 });
    expect(stepProgress("business")).toEqual({ index: 1, total: 4 });
    expect(stepProgress("business", { part: "contact" })).toEqual({ index: 3, total: 4 });
    expect(stepProgress("texting")).toEqual({ index: 4, total: 4 });
  });

  it("moves with every screen of bringing a number", () => {
    const seen = (["number", "carrier", "address", "timing"] as const).map((port) => stepProgress("number", { port }));
    expect(seen.map(({ index }) => index)).toEqual([3, 4, 5, 6]);
    expect(stepProgress("plan", { bringsNumber: true })).toEqual({ index: 7, total: 7 });
    expect(seen.every(({ total }) => total === 7)).toBe(true);
  });
});

describe("previousStepHref (honest Back navigation)", () => {
  it("walks back to number on plan for CA-no-US (editable until checkout, #79)", () => {
    // Formerly null (name/number locked at creation); #79 keeps the number step
    // open pre-checkout, so Back now honestly reaches it.
    const caOnly = snapshot({ company: { country: "CA", usTexting: false } });
    expect(previousStepHref("plan", caOnly)).toBe("/onboarding/number");
  });

  it("walks back to the nearest EDITABLE step for a US company", () => {
    const campaign = { data: COMPLETE_CAMPAIGN_DATA };
    const us = snapshot({ company: {}, campaign });
    expect(previousStepHref("plan", us)).toBe("/onboarding/number");
    expect(previousStepHref("business", snapshot({ company: { status: "active" }, campaign }))).toBeNull();
  });

  it("allows Back to name before creating the workspace", () => {
    const draftUs = snapshot({ company: null, draft: COMPLETE_DRAFT });
    expect(previousStepHref("number", draftUs)).toBe("/onboarding/name");
  });

  it("hides Back on the number step while editing an existing company (name is locked)", () => {
    // From the number step, the only preceding step is name, which stays locked
    // at creation — so an editing user has no honest Back target.
    expect(previousStepHref("number", snapshot({ company: {} }))).toBeNull();
  });

  it("returns null on the first step", () => {
    expect(previousStepHref("name", snapshot({ company: null }))).toBeNull();
  });
});

describe("hasPaid / setupComplete / pathForLocation", () => {
  it("paid statuses are active, past_due, unpaid", () => {
    expect(hasPaid("active")).toBe(true);
    expect(hasPaid("past_due")).toBe(true);
    expect(hasPaid("unpaid")).toBe(true);
    expect(hasPaid("incomplete")).toBe(false);
    expect(hasPaid("canceled")).toBe(false);
  });

  it("setupComplete needs an active number and an open US gate", () => {
    expect(
      setupComplete(
        snapshot({
          company: { status: "active", numbers: [{ status: "provisioning" }] },
        }),
      ),
    ).toBe(false);
    expect(
      setupComplete(
        snapshot({
          company: {
            country: "CA",
            usTexting: false,
            status: "active",
            numbers: [{ status: "active" }],
            campaign: null,
          },
        }),
      ),
    ).toBe(true);
  });

  it("locations map to routes", () => {
    expect(pathForLocation({ kind: "inbox" })).toBe("/inbox");
    expect(pathForLocation({ kind: "setting-up" })).toBe(
      "/onboarding/setting-up",
    );
    expect(pathForLocation({ kind: "step", step: "texting" })).toBe(
      "/onboarding/texting",
    );
  });
});

it("only resolves to steps that the guard allows", () => {
  const statuses: SubscriptionStatus[] = [
    "incomplete", "incomplete_expired", "active", "past_due", "unpaid", "canceled",
  ];
  const drafts = [{}, { name: "Crew" }, COMPLETE_DRAFT];
  const companies = [
    null,
    ...statuses.flatMap((status) => [
      { status },
      { status, country: "CA" as const, usTexting: false },
      { status, country: "CA" as const, usTexting: true },
    ]),
  ];
  for (const company of companies) {
    for (const draft of drafts) {
      for (const brand of [null, {}, { data: COMPLETE_BRAND_DATA }]) {
        for (const campaign of [null, {}, { data: COMPLETE_CAMPAIGN_DATA }]) {
          const state = snapshot({ company, draft, brand, campaign });
          const location = resolveOnboardingLocation(state);
          const allowed = location.kind !== "step" || stepAllowed(location.step, state);
          expect(allowed, JSON.stringify({ company, draft, brand, campaign, location })).toBe(true);
          for (const step of WIZARD_STEPS) {
            const back = previousStepHref(step, state);
            if (!back) continue;
            expect(WIZARD_STEPS.some((candidate) => back === `/onboarding/${candidate}` && stepAllowed(candidate, state))).toBe(true);
          }
        }
      }
    }
  }
});
