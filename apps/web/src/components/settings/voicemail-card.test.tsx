/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CompanyView } from "@/lib/api/types";
import { renderOpen } from "@/test/open-cards";
import { VoicemailCard } from "./voicemail-card";
import type * as VoicemailGreetings from "@/lib/api/voicemail-greetings";

const { updateMutate, deleteMutate, rows } = vi.hoisted(() => ({
  updateMutate: vi.fn(),
  deleteMutate: vi.fn(),
  rows: { current: [] as { id: string; name: string; duration_ms: number }[] },
}));

vi.mock("@/components/settings/greeting-recorder", () => ({
  GreetingRecorder: () => <button type="button">Record your own voice</button>,
}));
vi.mock("@/lib/api/companies", () => ({
  useUpdateCompany: () => ({ isPending: false, mutate: updateMutate }),
}));
vi.mock("@/lib/api/voicemail-greetings", async () => ({
  ...(await vi.importActual<typeof VoicemailGreetings>("@/lib/api/voicemail-greetings")),
  useVoicemailGreetings: () => ({ data: { data: rows.current } }),
  useDeleteGreeting: () => ({ isPending: false, mutate: deleteMutate }),
}));

const RECORDING = { id: "g1", name: "Voicemail greeting", duration_ms: 8200 };

function company(over: Partial<CompanyView> = {}) {
  return {
    name: "Reed Roofing",
    locale: "en",
    voicemail_greeting: null,
    voicemail_greeting_id: null,
    ...over,
  } as CompanyView;
}

function choose(option: string) {
  fireEvent.keyDown(screen.getByLabelText("Callers hear"), { key: "ArrowDown" });
  fireEvent.click(screen.getByRole("option", { name: option }));
}

beforeEach(() => {
  updateMutate.mockReset();
  deleteMutate.mockReset();
  rows.current = [];
});
afterEach(cleanup);

describe(VoicemailCard, () => {
  it("shows only the written greeting until something is recorded", () => {
    renderOpen(<VoicemailCard company={company()} canEdit />);
    expect(screen.getByLabelText<HTMLTextAreaElement>("Your greeting").value).toContain(
      "You've reached Reed Roofing",
    );
    expect(screen.queryByLabelText("Callers hear")).toBeNull();
    expect(screen.queryByRole("button", { name: "Save greeting" })).toBeNull();
  });

  it("saves changed words", () => {
    renderOpen(<VoicemailCard company={company()} canEdit />);
    fireEvent.change(screen.getByLabelText("Your greeting"), {
      target: { value: "Leave a message for Reed." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save greeting" }));
    expect(updateMutate).toHaveBeenCalledWith(
      { voicemail_greeting: "Leave a message for Reed." },
      expect.anything(),
    );
  });

  it("puts the written words away while a recording plays", () => {
    rows.current = [RECORDING];
    renderOpen(<VoicemailCard company={company({ voicemail_greeting_id: "g1" })} canEdit />);
    expect(screen.getByLabelText("Callers hear").textContent).toContain(
      "Voicemail greeting (0:08)",
    );
    expect(screen.queryByLabelText("Your greeting")).toBeNull();
  });

  it("does not show written words nobody hears while the recordings load", () => {
    renderOpen(<VoicemailCard company={company({ voicemail_greeting_id: "g1" })} canEdit />);
    expect(screen.queryByLabelText("Your greeting")).toBeNull();
  });

  it("goes back to the written greeting and to a recording", () => {
    rows.current = [RECORDING];
    const { rerender } = renderOpen(
      <VoicemailCard company={company({ voicemail_greeting_id: "g1" })} canEdit />,
    );
    choose("The written greeting, read aloud");
    expect(updateMutate).toHaveBeenLastCalledWith(
      { voicemail_greeting_id: null },
      expect.anything(),
    );

    rerender(<VoicemailCard company={company()} canEdit />);
    choose("Voicemail greeting (0:08)");
    expect(updateMutate).toHaveBeenLastCalledWith(
      { voicemail_greeting_id: "g1" },
      expect.anything(),
    );
  });

  it("asks before deleting a recording callers may be hearing", async () => {
    rows.current = [RECORDING];
    renderOpen(<VoicemailCard company={company({ voicemail_greeting_id: "g1" })} canEdit />);
    fireEvent.click(screen.getByRole("button", { name: "Delete Voicemail greeting" }));
    await screen.findByText(/back to the written words/i);
    expect(deleteMutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(deleteMutate).toHaveBeenCalledWith("g1", expect.anything()));
  });

  it("leaves someone who cannot edit nothing to change", () => {
    renderOpen(<VoicemailCard company={company()} canEdit={false} />);
    const [header, ...others] = screen.getAllByRole("button");
    expect(header?.getAttribute("aria-expanded")).toBe("true");
    expect(others).toEqual([]);
    expect(screen.getByText(/only owners and admins/i)).toBeInstanceOf(Element);
  });
});
