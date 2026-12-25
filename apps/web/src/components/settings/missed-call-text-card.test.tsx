import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { CompanyView } from "@/lib/api/types";
import { MissedCallTextCard } from "./missed-call-text-card";

vi.mock("@/components/settings/setting-choice-note", () => ({ SettingChoiceNote: () => null }));
vi.mock("@/lib/api/companies", () => ({
  useUpdateCompany: () => ({ isPending: false, mutate: vi.fn(), mutateAsync: vi.fn() }),
}));

function render(changes: Partial<CompanyView>): string {
  const company = {
    name: "Ace Plumbing",
    mctb_enabled: true,
    mctb_message: null,
    numbers: [],
    ...changes,
  } as unknown as CompanyView;
  return renderToStaticMarkup(<MissedCallTextCard company={company} canEdit />);
}

describe(MissedCallTextCard, () => {
  it("shows only its switch while it is off", () => {
    const html = render({ mctb_enabled: false });
    expect(html).toContain("Text back missed calls");
    expect(html).not.toContain("Your text-back message");
    expect(html).not.toContain("What the caller gets");
  });

  it("says when every number is a landline, whose calls ring another carrier", () => {
    const numbers = [{ status: "active", source: "hosted" }] as CompanyView["numbers"];
    expect(render({ numbers, mctb_enabled: false })).toContain("Calls to your landline stay with your carrier.");
    expect(render({})).not.toContain("Calls to your landline");
  });

  it("starts from the default and shows it as the caller gets it", () => {
    const html = render({});
    expect(html).toMatch(/>\s*Sorry we missed your call! This is \{business_name\}/);
    expect(html).toContain("This is Ace Plumbing.");
  });

  it("shows the owner's own words as the caller gets them", () => {
    const html = render({ mctb_message: "You reached {business_name}. Text us your street address." });
    expect(html).toContain("You reached Ace Plumbing. Text us your street address.");
  });

  it("starts a French workspace from the French words its callers get", () => {
    expect(render({ locale: "fr-CA" })).toContain("nous avons manque votre appel");
  });
});
