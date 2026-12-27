import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { RegistrationUiState } from "./registration-ui-state";
import { WorkspaceStatusBanner } from "./status-banner";

const { derived, company, pathname, canOpen } = vi.hoisted(() => {
  const derivedState: { current: RegistrationUiState } = { current: { kind: "none" } };
  const companyQuery: { current: { data: unknown } } = { current: { data: undefined } };
  const path: { current: string } = { current: "/inbox" };
  return { derived: derivedState, company: companyQuery, pathname: path, canOpen: { current: true } };
});

vi.mock("next/navigation", () => ({ usePathname: () => pathname.current }));
vi.mock("@/lib/api/companies", () => ({ useCompany: () => company.current }));
vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ role: "owner" }),
}));
vi.mock("@/components/settings/settings-link-guard", () => ({
  useCanOpenSettings: () => () => canOpen.current,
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
  pathname.current = "/inbox";
  company.current = { data: view };
  canOpen.current = true;
});

describe("WorkspaceStatusBanner for a number that waits on somebody", () => {
  it("names the number and opens the page that fixes it", () => {
    derived.current = { kind: "none" };
    company.current = {
      data: { ...view, needs_you: { kind: "transfer_rejected", number: "+14155550123" } },
    };
    const html = renderToStaticMarkup(<WorkspaceStatusBanner />);
    expect(html).toContain("(415) 555-0123 can&#x27;t move yet");
    expect(html).toContain('href="/settings/numbers#needs-you"');
    expect(html).toContain("Fix it");
  });

  it("goes to the registration when that is what waits", () => {
    derived.current = { kind: "none" };
    company.current = {
      data: { ...view, needs_you: { kind: "registration_rejected", number: null } },
    };
    expect(renderToStaticMarkup(<WorkspaceStatusBanner />)).toContain(
      'href="/settings/numbers#us-registration"',
    );
  });

  it("puts a failed payment first for somebody who can pay it", () => {
    derived.current = { kind: "payment_issue" };
    company.current = {
      data: { ...view, needs_you: { kind: "registration_suspended", number: null } },
    };
    const html = renderToStaticMarkup(<WorkspaceStatusBanner />);
    expect(html).toContain('href="/settings/billing"');
    expect(html).not.toContain("US texts are stopped");
  });

  it("is not on the page it leads to", () => {
    derived.current = { kind: "none" };
    company.current = {
      data: { ...view, needs_you: { kind: "transfer_rejected", number: "+14155550123" } },
    };
    pathname.current = "/settings/numbers";
    expect(renderToStaticMarkup(<WorkspaceStatusBanner />)).toBe("");
  });

  it("says a rejected registration needs a fix", () => {
    derived.current = { kind: "rejected" };
    expect(renderToStaticMarkup(<WorkspaceStatusBanner />)).toContain("Your US texting needs a fix");
  });

  it("opens the box for the code, and isn't over the box itself", () => {
    derived.current = { kind: "otp_pending" };
    expect(renderToStaticMarkup(<WorkspaceStatusBanner />)).toContain(
      'href="/settings/numbers#us-registration"',
    );
    pathname.current = "/settings/numbers";
    expect(renderToStaticMarkup(<WorkspaceStatusBanner />)).toBe("");
  });

  it("opens the setup page for the code when somebody can't open Numbers", () => {
    derived.current = { kind: "otp_pending" };
    canOpen.current = false;
    expect(renderToStaticMarkup(<WorkspaceStatusBanner />)).toContain(
      'href="/onboarding/setting-up"',
    );
  });

  it("stays quiet for something this version has no words for", () => {
    derived.current = { kind: "none" };
    company.current = { data: { ...view, needs_you: { kind: "something_new", number: null } } };
    expect(renderToStaticMarkup(<WorkspaceStatusBanner />)).toBe("");
  });

  it("tells the crew the US texts stopped instead of saying they are in review", () => {
    derived.current = { kind: "suspended" };
    expect(renderToStaticMarkup(<WorkspaceStatusBanner />)).toContain("Your US texts are stopped");
  });
});
