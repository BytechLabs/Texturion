/**
 * The banner reads GET /v1/registration only for the code prompt, the one
 * state that names a phone from the wizard data. Every other state is drawn
 * from the company view alone.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { RegistrationUiState } from "./registration-ui-state";
import { WorkspaceStatusBanner } from "./status-banner";

const { registration, derived, company } = vi.hoisted(() => {
  const derivedState: { current: RegistrationUiState } = { current: { kind: "none" } };
  const companyQuery: { current: { data: unknown } } = { current: { data: undefined } };
  const registrationQuery = vi.fn<(enabled?: boolean) => { data: undefined }>(() => ({
    data: undefined,
  }));
  return { registration: registrationQuery, derived: derivedState, company: companyQuery };
});

vi.mock("@/lib/api/registration", () => ({ useRegistration: registration }));
vi.mock("@/lib/api/companies", () => ({ useCompany: () => company.current }));
vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ role: "owner" }),
}));
vi.mock("@/components/settings/settings-link-guard", () => ({
  useCanOpenSettings: () => () => true,
}));
vi.mock("@/lib/use-now", () => ({ useNow: () => Date.now() }));
vi.mock("./registration-ui-state", () => ({
  deriveRegistrationUiState: () => derived.current,
}));


const view = {
  country: "US",
  us_texting_enabled: true,
  subscription_status: "active",
  numbers: [],
  registration: { brand: null, campaign: null },
};

beforeEach(() => {
  registration.mockClear();
  company.current = { data: view };
});

describe("WorkspaceStatusBanner registration read", () => {
  it("asks for the wizard data only when the code prompt shows", () => {
    derived.current = { kind: "otp_pending" };
    expect(renderToStaticMarkup(<WorkspaceStatusBanner />)).toContain(
      'href="/onboarding/setting-up"',
    );
    expect(registration).toHaveBeenLastCalledWith(true);
  });

  it("leaves it alone in every other state, and while the company loads", () => {
    for (const kind of ["none", "approved", "payment_issue"] as const) {
      derived.current = { kind };
      renderToStaticMarkup(<WorkspaceStatusBanner />);
      expect(registration, kind).toHaveBeenLastCalledWith(false);
    }
    company.current = { data: undefined };
    renderToStaticMarkup(<WorkspaceStatusBanner />);
    expect(registration).toHaveBeenLastCalledWith(false);
  });
});

describe("WorkspaceStatusBanner for a number that waits on somebody", () => {
  it("names the number and opens the page that fixes it", () => {
    derived.current = { kind: "none" };
    company.current = {
      data: { ...view, needs_you: { kind: "transfer_rejected", number: "+14155550123" } },
    };
    const html = renderToStaticMarkup(<WorkspaceStatusBanner />);
    expect(html).toContain("(415) 555-0123 can&#x27;t move yet");
    expect(html).toContain('href="/settings/numbers"');
    expect(html).toContain("Fix it");
  });

  it("stays quiet for something this version has no words for", () => {
    derived.current = { kind: "none" };
    company.current = { data: { ...view, needs_you: { kind: "something_new", number: null } } };
    expect(renderToStaticMarkup(<WorkspaceStatusBanner />)).toBe("");
  });

  it("tells the crew the US texts stopped instead of saying they are in review", () => {
    derived.current = { kind: "suspended" };
    expect(renderToStaticMarkup(<WorkspaceStatusBanner />)).toContain("The carriers stopped your US texts");
  });
});
