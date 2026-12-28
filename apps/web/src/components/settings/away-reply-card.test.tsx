import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { CompanyView } from "@/lib/api/types";
import { AwayReplyCard } from "./away-reply-card";

vi.mock("@/components/settings/setting-choice-note", () => ({ SettingChoiceNote: () => null }));
vi.mock("@/lib/api/companies", () => ({
  useUpdateCompany: () => ({ isPending: false, mutate: vi.fn(), mutateAsync: vi.fn() }),
}));

const NO_HOURS = "No business hours are set";

function render(changes: Partial<CompanyView>): string {
  const company = {
    name: "Ace Plumbing",
    business_hours: { mon: { open: "08:00", close: "17:00" } },
    away_enabled: true,
    away_message: "We're closed. Reply URGENT for a no-heat emergency.",
    ...changes,
  } as unknown as CompanyView;
  return renderToStaticMarkup(<AwayReplyCard company={company} canEdit />);
}

describe(AwayReplyCard, () => {
  it("leads to the hours while none are set, because the reply depends on them", () => {
    const html = render({ business_hours: {} });
    expect(html).toContain(NO_HOURS);
    expect(html).toContain('href="/settings/business-hours"');
  });

  it("says nothing about hours once they are set", () => {
    expect(render({})).not.toContain(NO_HOURS);
  });

  it("shows names instead of codes", () => {
    const html = render({ away_message: "Hi {first_name}, {business_name} is closed." });
    expect(html).toContain("Hi [first name], Ace Plumbing is closed.");
  });

  it("says on the shut card that the reply names a word nobody is alerted about", () => {
    const html = render({
      emergency_keyword_enabled: true,
      emergency_effective_keywords: ["URGENT"],
      away_message: "In an emergency, reply HELPME.",
    });
    expect(html).toContain('aria-expanded="false"');
    expect(html.match(/role="alert"/g)).toHaveLength(1);
  });

  it("shows only its switch while it is off", () => {
    const html = render({ away_enabled: false, business_hours: {} });
    expect(html.match(/Text customers back when you&#x27;re closed/g)).toHaveLength(1);
    expect(html).not.toContain("Your away message");
    expect(html).not.toContain(NO_HOURS);
  });
});
