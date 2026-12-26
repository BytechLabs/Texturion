// @vitest-environment happy-dom
/**
 * #481: the text a business that left sends back. What is pinned here is what the card says, and
 * what it must never do on its own.
 */
import { cleanup, fireEvent, render as mount, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  company: {
    data: undefined as
      | {
          subscription_status: string;
          canceled_at: string | null;
          offramp_message?: string | null;
        }
      | undefined,
  },
  update: { mutate: vi.fn(), isPending: false },
}));

vi.mock("@/lib/api/companies", () => ({
  useCompany: () => state.company,
  useUpdateCompany: () => state.update,
}));

const { OffRampCard } = await import("./off-ramp-card");

function render(company?: {
  subscription_status: string;
  canceled_at: string | null;
  offramp_message?: string | null;
}): string {
  state.company.data = company;
  return renderToStaticMarkup(<OffRampCard />);
}

const canceled = {
  subscription_status: "canceled",
  canceled_at: "2026-07-01T00:00:00.000Z",
};

afterEach(cleanup);

describe("OffRampCard", () => {
  it("says one sentence, and leaves the date to the notice above it", () => {
    const html = render(canceled);
    expect(html).toContain("Anyone who texts your old number gets this back, once each.");
    expect(html).not.toContain("2026");
    expect(html).not.toContain("characters");
  });

  it("counts the characters only near the end", () => {
    state.company.data = canceled;
    mount(<OffRampCard />);
    const box = screen.getByRole("textbox");
    fireEvent.change(box, { target: { value: "a".repeat(200) } });
    expect(screen.queryByText(/characters/)).toBeNull();
    fireEvent.change(box, { target: { value: "a".repeat(300) } });
    expect(screen.getByText("300 of 320 characters.")).toBeInstanceOf(Element);
  });

  it("offers an example, never a draft", () => {
    // A message we wrote and they accepted is still ours, sent to people who
    // never agreed to hear from us. The example is a placeholder, so the field
    // is genuinely empty until they type.
    const html = render(canceled);
    expect(html).toContain('placeholder="We');
    expect(html).not.toMatch(/value="We&#x27;ve moved/);
  });

  it("shows nothing at all to a workspace that is still here", () => {
    // Offering this to a paying customer would read as us expecting them to go.
    expect(render({ subscription_status: "active", canceled_at: null })).toBe("");
    expect(render({ subscription_status: "past_due", canceled_at: null })).toBe("");
  });

  it("shows nothing before the company has loaded", () => {
    expect(render(undefined)).toBe("");
  });

  it("offers a way to turn it off once it is on", () => {
    const html = render({ ...canceled, offramp_message: "We moved to 555-0123" });
    expect(html).toContain("Turn off");
  });

  it("does not offer to turn off something that was never on", () => {
    expect(render(canceled)).not.toContain("Turn off");
  });

  it("never argues with the decision to leave", () => {
    // This is a business winding down, and how we behave on the way out is the
    // referral channel (#399). No retention pitch, no guilt.
    const html = render(canceled).toLowerCase();
    for (const pitch of ["stay", "reconsider", "sure you want", "come back", "instead of leaving"]) {
      expect(html, `copy must not say "${pitch}"`).not.toContain(pitch);
    }
  });
});
