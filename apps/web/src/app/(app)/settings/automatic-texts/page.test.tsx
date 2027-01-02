import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CompanyView } from "@/lib/api/types";
import AutomaticTextsSettingsPage from "./page";

const { state } = vi.hoisted(() => ({ state: { company: {} } }));

vi.mock("next/navigation", () => ({
  usePathname: () => "/settings/automatic-texts",
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/lib/api/companies", () => ({
  useCompany: () => ({ isPending: false, isError: false, data: state.company }),
  useUpdateCompany: () => ({ isPending: false, mutate: vi.fn(), mutateAsync: vi.fn() }),
}));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => ({ role: "owner" }) }));
vi.mock("@/lib/api/appointment-reminders", () => ({
  useReminderRules: () => ({ isError: false, data: { rules: [], suggested: [], cap: 2 } }),
  useSaveReminderRules: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/components/settings/setting-choice-note", () => ({ SettingChoiceNote: () => null }));

const PENDING = "until your registration is approved";

function company(changes: Partial<CompanyView> = {}) {
  return {
    name: "Ace Plumbing",
    country: "US",
    us_texting_enabled: true,
    business_hours: {},
    numbers: [],
    mctb_enabled: true,
    away_enabled: true,
    front_desk_enabled: false,
    front_desk_effective_questions: [],
    emergency_keyword_enabled: true,
    registration: { brand: null, campaign: { status: "approved", deactivated_at: null } },
    ...changes,
  } as unknown as CompanyView;
}

const render = () => renderToStaticMarkup(<AutomaticTextsSettingsPage />);

beforeEach(() => {
  state.company = company();
});

describe("/settings/automatic-texts", () => {
  it("has a card for every text that goes out by itself", () => {
    const html = render();
    const titles = [...html.matchAll(/<h2[^>]*>(?:<(?:label|button)[^>]*>)?([^<]+)</g)].map((match) => match[1]);
    expect(titles).toEqual([
      "Text back missed calls",
      "Text customers back when you&#x27;re closed",
      "Alert everyone about an emergency",
      "Ask new customers a few questions",
      "Appointment reminders",
      "Ask how it went after a task",
    ]);
  });
});

describe("who the texts can reach", () => {
  it("says once that US customers wait for the registration", () => {
    state.company = company({ registration: { brand: null, campaign: null } });
    expect(render().split(PENDING)).toHaveLength(2);
  });

  it("says when US texting was never turned on", () => {
    state.company = company({
      country: "CA",
      us_texting_enabled: false,
      registration: { brand: null, campaign: null },
    });
    expect(render()).toContain("US texting isn&#x27;t on for this workspace");
  });

  it("says nothing once US texting is approved", () => {
    expect(render()).not.toContain(PENDING);
  });
});
