import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { NewCustomerCard } from "./new-customer-card";

vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ role: "owner", companyId: "company_1" }),
}));
vi.mock("@/lib/api/companies", () => ({
  useUpdateCompany: () => ({ isPending: false, mutate: vi.fn() }),
  useSettingChoices: () => ({ data: { data: [] } }),
}));

function draw(over: Record<string, unknown> = {}): string {
  const company = {
    first_message_identification: false,
    first_message_identification_suffix: null,
    quiet_hours_confirm_enabled: true,
    ...over,
  } as never;
  return renderToStaticMarkup(<NewCustomerCard company={company} />);
}

describe(NewCustomerCard, () => {
  it("shows the server's own signature once signing is on", () => {
    expect(draw()).not.toContain("Reply STOP");
    expect(
      draw({
        first_message_identification: true,
        first_message_identification_suffix: " - Reed Roofing. Reply STOP to opt out",
      }),
    ).toContain("“- Reed Roofing. Reply STOP to opt out”");
  });

  // #225: read as "quiet hours are off", this switch would promise something
  // the server does not do.
  it("says automatic texts still wait when it stops asking at night", () => {
    const boundary = "Automatic texts still wait for the customer&#x27;s morning.";
    expect(draw()).not.toContain(boundary);
    expect(draw({ quiet_hours_confirm_enabled: false })).toContain(boundary);
  });
});
