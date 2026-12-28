/**
 * @vitest-environment happy-dom
 *
 * #278 — after-hours calling, on the settings screen.
 *
 * AH-C2 is the one that decides whether this card is honest. With no business
 * hours set there is no "after hours", so every option here is inert — and an
 * owner who picks "take a message" and watches nothing ever happen has been
 * failed silently, which is the worst way to fail somebody. The warning is the
 * feature.
 */
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderOpen } from "@/test/open-cards";
import { AfterHoursCallsCard } from "./after-hours-calls-card";

// #725: the effect note reads company and query context these tests do not mount.
vi.mock("@/components/settings/setting-choice-note", () => ({ SettingChoiceNote: () => null }));
vi.mock("@/components/settings/call-effect-note", () => ({ CallEffectNote: () => null }));

const { updateMutate, greetingRows } = vi.hoisted(() => ({
  updateMutate: vi.fn(),
  greetingRows: { current: [] as Record<string, unknown>[] },
}));

vi.mock("@/components/settings/greeting-recorder", () => ({
  GreetingRecorder: ({ useFor }: { useFor: string }) => <button type="button">{useFor}</button>,
}));
vi.mock("@/lib/api/companies", () => ({
  useUpdateCompany: () => ({ isPending: false, mutate: updateMutate }),
}));
vi.mock("@/lib/api/voicemail-greetings", () => ({
  useVoicemailGreetings: (enabled: boolean) => ({
    data: { data: enabled ? greetingRows.current : [] },
  }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));


beforeEach(() => {
  updateMutate.mockReset();
  greetingRows.current = [];
});
afterEach(cleanup);

const WEEKDAYS = {
  mon: { open: "08:00", close: "17:00" },
  tue: { open: "08:00", close: "17:00" },
};

function company(over: Record<string, unknown> = {}) {
  return {
    name: "Reed Roofing",
    after_hours_calls: "ring_everyone",
    after_hours_greeting_id: null,
    business_hours: WEEKDAYS,
    ...over,
  } as never;
}

describe("#278 after-hours calling", () => {
  it("AH-C1: the default is the product as it was, and it is the one selected", () => {
    // #278's own devil's-advocate section: a badly-built phone tree makes a
    // small business sound like a call centre. Ring-all stays the recommended
    // shape, so it is first and it is where every workspace starts.
    renderOpen(<AfterHoursCallsCard company={company()} canEdit />);
    const chosen = screen.getByRole("radio", { checked: true });
    expect(chosen.textContent).toMatch(/ring everyone/i);
  });

  it("AH-C2: with no hours set, it offers the hours instead of choices that would do nothing", () => {
    renderOpen(<AfterHoursCallsCard company={company({ business_hours: {} })} canEdit />);
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.getByRole("link", { name: "Set business hours" }).getAttribute("href")).toBe(
      "/settings/business-hours",
    );
  });

  it("AH-C3: each option says what a caller and a crew actually get", () => {
    // "On-call only" is a label. "Everyone else's phone stays quiet" is the
    // decision somebody is making.
    renderOpen(<AfterHoursCallsCard company={company()} canEdit />);
    const options = screen.getAllByRole("radio");
    expect(options).toHaveLength(3);
    expect(options[1].textContent).toMatch(/on call/i);
    // The widen-on-uncertainty rule is stated where it is chosen, because a
    // crew that believes nobody rings when no shift is set would set one they
    // do not need.
    expect(options[1].textContent).toMatch(/everyone's phone rings/i);
    expect(options[2].textContent).toMatch(/voicemail/i);
  });

  it("AH-C4: choosing sends exactly the one field", () => {
    renderOpen(<AfterHoursCallsCard company={company()} canEdit />);
    fireEvent.click(screen.getAllByRole("radio")[2]);
    expect(updateMutate).toHaveBeenCalledWith(
      { after_hours_calls: "voicemail" },
      expect.anything(),
    );
  });

  it("AH-C5: the greeting picker appears only once it could matter", () => {
    // A recording for a situation that never routes anywhere is a control with
    // no effect, and a settings screen full of those is how people stop
    // reading them.
    greetingRows.current = [{ id: "g1", name: "After hours" }];
    const { unmount } = renderOpen(
      <AfterHoursCallsCard company={company()} canEdit />,
    );
    expect(screen.queryByLabelText("Callers hear")).toBeNull();
    expect(screen.queryByRole("button", { name: "after_hours" })).toBeNull();
    unmount();

    renderOpen(
      <AfterHoursCallsCard
        company={company({ after_hours_calls: "voicemail" })}
        canEdit
      />,
    );
    expect(screen.getByLabelText("Callers hear")).toBeInstanceOf(Element);
    expect(screen.getByRole("button", { name: "after_hours" })).toBeInstanceOf(Element);
  });

  it("AH-C6: a member who cannot edit sees the state, not the controls", () => {
    renderOpen(<AfterHoursCallsCard company={company()} canEdit={false} />);
    for (const option of screen.getAllByRole("radio")) {
      expect((option as HTMLButtonElement).disabled).toBe(true);
    }
    expect(screen.getByText(/only owners and admins/i)).toBeInstanceOf(Element);
  });
});
