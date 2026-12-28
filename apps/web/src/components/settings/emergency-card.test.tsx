/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render as renderClosed, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  EMERGENCY_KEYWORDS,
  EMERGENCY_SAFETY_LINE,
  emergencyReplyBody,
} from "@loonext/shared";
import type { CompanyView } from "@/lib/api/types";
import { renderOpen } from "@/test/open-cards";
import { EmergencyCard } from "./emergency-card";

/**
 * #460 — the founder's complaint was that the product assumes a trade. The
 * fixes that had to reach a screen are the two an owner can see: which words
 * count, and what goes back.
 *
 * Everything asserted here is a property that would be silently wrong rather
 * than visibly broken, which is why they are worth pinning:
 *
 *   - an owner who never opened this screen sees the words REALLY being matched,
 *     not an empty box (Smart Defaults; an empty box reads as "nothing is
 *     watched for", the opposite of the truth)
 *   - the safety line is shown under the reply whatever the owner wrote, because
 *     that is the one sentence they cannot remove and the only way they learn it
 *     is by seeing it
 *   - the card survives a response from an API that predates #460
 */

const mutate = vi.fn();
vi.mock("@/components/settings/setting-choice-note", () => ({ SettingChoiceNote: () => null }));
vi.mock("@/lib/api/companies", () => ({
  useUpdateCompany: () => ({ isPending: false, mutate }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));


function companyWith(overrides: Partial<CompanyView>): CompanyView {
  return {
    name: "Ace Locksmith",
    emergency_keyword_enabled: true,
    emergency_reply_enabled: true,
    emergency_keywords: null,
    emergency_message: null,
    emergency_effective_keywords: [...EMERGENCY_KEYWORDS],
    emergency_effective_message: emergencyReplyBody(null),
    emergency_message_is_custom: false,
    emergency_keywords_are_custom: false,
    ...overrides,
  } as unknown as CompanyView;
}

const render = (company: CompanyView, canEdit = true) =>
  renderOpen(<EmergencyCard company={company} canEdit={canEdit} />).container.innerHTML;

afterEach(cleanup);

describe("EmergencyCard — #460", () => {
  it("shows the words really being matched, not an empty box", () => {
    // The default state for every workspace that has never opened this screen.
    const html = render(companyWith({}));
    for (const word of EMERGENCY_KEYWORDS) {
      expect(html).toContain(word);
    }
  });

  it("shows while it is closed what the customer gets, and only the words when they get nothing", () => {
    const line = (company: CompanyView) =>
      renderClosed(<EmergencyCard company={company} canEdit />).container.textContent;
    expect(line(companyWith({}))).toContain(emergencyReplyBody(null));
    cleanup();
    expect(line(companyWith({ emergency_reply_enabled: false }))).toContain(EMERGENCY_KEYWORDS.join(", "));
  });

  it("shows the owner's own words once they have set them", () => {
    const html = render(
      companyWith({
        emergency_keywords: ["LOCKEDOUT"],
        emergency_effective_keywords: ["LOCKEDOUT"],
        emergency_keywords_are_custom: true,
      }),
    );
    expect(html).toContain("LOCKEDOUT");
    expect(html).not.toContain("URGENT");
  });

  it("shows the safety line under the reply, whatever the owner wrote", () => {
    // An owner editing the body has to see
    // that one sentence follows it, or they will believe they removed it and
    // find out from a customer.
    const html = render(
      companyWith({
        emergency_message: "On our way when we can.",
        emergency_effective_message: emergencyReplyBody("On our way when we can."),
        emergency_message_is_custom: true,
      }),
    );
    expect(html).toContain(EMERGENCY_SAFETY_LINE);
    expect(html).toContain("always added at the end");
  });

  it("starts from the default reply, without the line nobody can edit", () => {
    const html = render(companyWith({}));
    const box = /<textarea[^>]*>([^<]*)</.exec(html)?.[1];
    expect(box).toContain("Flagged as urgent");
    expect(box).not.toContain("call 911");
  });

  it("names no trade in the default reply", () => {
    // The founder's actual complaint, asserted on the surface that shows it.
    const html = render(companyWith({}));
    for (const trade of ["smell gas", "utility", "no-heat", "burst-pipe"]) {
      expect(html).not.toContain(trade);
    }
  });

  it("survives a response from an API that predates this feature", () => {
    // An older server sends none of the derived fields. Reading `.length` off
    // `undefined` took the whole settings page down before this was guarded,
    // which is a worse bug than the copy this feature replaces.
    const stale = {
      name: "Ace Locksmith",
      emergency_keyword_enabled: true,
      emergency_reply_enabled: true,
    } as unknown as CompanyView;
    const html = render(stale);
    expect(html).toContain(EMERGENCY_SAFETY_LINE);
    // Falls back to the product list rather than rendering nothing.
    expect(html).toContain("URGENT");
    expect(html).not.toContain("undefined");
  });

  it("hides the editing affordances from a member", () => {
    const html = render(companyWith({}), false);
    expect(html).not.toContain("Add an emergency word");
    expect(html).not.toContain("Remove URGENT");
    // But they can still READ what the workspace does, which is the point of
    // showing the card at all.
    expect(html).toContain("URGENT");
  });
});

describe("changing what counts as an emergency", () => {
  const ALERT = { name: "Alert everyone about an emergency" };

  afterEach(() => mutate.mockReset());

  it("saves a word as soon as it is added or removed", () => {
    renderOpen(<EmergencyCard company={companyWith({ emergency_effective_keywords: ["URGENT", "SOS"] })} canEdit />);

    fireEvent.change(screen.getByLabelText("Add an emergency word"), { target: { value: "flood" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove SOS" }));

    expect(mutate.mock.calls.map(([patch]) => patch as unknown)).toEqual([
      { emergency_keywords: ["URGENT", "SOS", "FLOOD"] },
      { emergency_keywords: ["URGENT"] },
    ]);
  });

  it("keeps the last word and says how to turn the alert off", () => {
    renderOpen(<EmergencyCard company={companyWith({ emergency_effective_keywords: ["URGENT"] })} canEdit />);
    fireEvent.click(screen.getByRole("button", { name: "Remove URGENT" }));
    expect(mutate).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("turn off the switch above");
  });

  it("saves the alert switch at once", () => {
    renderOpen(<EmergencyCard company={companyWith({})} canEdit />);
    fireEvent.click(screen.getByRole("switch", ALERT));
    expect(mutate.mock.calls[0][0]).toEqual({ emergency_keyword_enabled: false });
  });

  it("with the alert off, hides the words and warns if the away reply still offers one", () => {
    const off = { emergency_keyword_enabled: false, away_message: "Reply URGENT and we'll call you." };
    const view = renderOpen(<EmergencyCard company={companyWith({ ...off, away_enabled: true })} canEdit />);
    expect(screen.queryByText("SOS")).toBeNull();
    expect(screen.queryByRole("alert")).not.toBeNull();

    view.rerender(<EmergencyCard company={companyWith({ ...off, away_enabled: false })} canEdit />);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
