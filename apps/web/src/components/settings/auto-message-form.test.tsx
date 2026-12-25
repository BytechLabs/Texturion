/**
 * @vitest-environment happy-dom
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AutoMessageForm } from "./auto-message-form";

const { save } = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("@/lib/api/companies", () => ({
  useUpdateCompany: () => ({ mutateAsync: save }),
}));

const DEFAULT_TEXT = "We are out right now.";

function openForm(saved: string | null = null) {
  const view = render(
    <AutoMessageForm
      settingKey="away_message"
      label="Your away message"
      hint="{business_name} fills in automatically."
      saved={saved}
      defaultText={DEFAULT_TEXT}
      canEdit
    >
      {(message) => <output>{message}</output>}
    </AutoMessageForm>,
  );
  return { ...view, box: screen.getByLabelText<HTMLTextAreaElement>("Your away message") };
}

function type(box: HTMLTextAreaElement, value: string) {
  fireEvent.change(box, { target: { value } });
}

async function wait(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

beforeEach(() => {
  vi.useFakeTimers();
  save.mockReset();
  save.mockResolvedValue({});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe(AutoMessageForm, () => {
  it("starts from the words that go out today, with no save button", () => {
    const { box } = openForm();
    expect(box.value).toBe(DEFAULT_TEXT);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("saves once after the last word is typed, and says so", async () => {
    const { box } = openForm();
    type(box, "Back at seven");
    type(box, "Back at eight");
    await wait(5000);
    expect(save.mock.calls).toEqual([[{ away_message: "Back at eight" }]]);
  });

  it("says it saved", async () => {
    const { box } = openForm();
    type(box, "Back at eight");
    await wait(900);
    expect(screen.queryByText("Saved")).not.toBeNull();
  });

  it("gives what is under the box the words as they are typed", () => {
    const { box } = openForm();
    type(box, "Back at eight");
    expect(screen.getByRole("status").textContent).toBe("Back at eight");
  });

  it("keeps the default when the box is cleared and left", async () => {
    const { box } = openForm();
    type(box, "");
    fireEvent.blur(box);
    await wait(5000);
    expect(box.value).toBe(DEFAULT_TEXT);
    expect(save).not.toHaveBeenCalled();
  });

  it("goes back to the default when an owner clears their own words", async () => {
    const { box } = openForm("Back at eight");
    type(box, "");
    await wait(900);
    expect(save.mock.calls).toEqual([[{ away_message: null }]]);
  });

  it("sends the last edit once when the page is left before it saved", async () => {
    const { box, unmount } = openForm();
    type(box, "On a job, text me");
    await wait(300);
    unmount();
    await wait(5000);
    expect(save.mock.calls).toEqual([[{ away_message: "On a job, text me" }]]);
  });

  it("says so when it could not be saved, and keeps the words", async () => {
    save.mockRejectedValue(new Error("offline"));
    const { box } = openForm();
    type(box, "Back at eight");
    await wait(900);
    expect(screen.getByRole("alert").textContent).not.toBe("");
    expect(box.value).toBe("Back at eight");
  });
});
