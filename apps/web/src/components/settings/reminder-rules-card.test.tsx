/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTranslate } from "@/i18n/translate";
import type { ReminderRule } from "@/lib/api/appointment-reminders";
import { renderOpen } from "@/test/open-cards";
import { ReminderRulesCard } from "./reminder-rules-card";

const query: {
  data: { rules: ReminderRule[]; suggested: ReminderRule[]; cap: number } | undefined;
  isError: boolean;
} = { data: undefined, isError: false };
const save = vi.fn();
const refetch = vi.fn();
const t = makeTranslate("en");

vi.mock("@/lib/api/appointment-reminders", () => ({
  useReminderRules: () => ({ ...query, refetch }),
  useSaveReminderRules: () => ({ mutateAsync: save, isPending: false }),
}));


const SUGGESTED: ReminderRule[] = [
  { offset_minutes: 1440, body: "See you {job_day}", enabled: true },
  { offset_minutes: 120, body: "On our way", enabled: true },
];

function rules(body: string, enabled = true) {
  return {
    rules: [{ id: "r-1", offset_minutes: 1440, body, enabled }],
    suggested: SUGGESTED,
    cap: 3,
  };
}

afterEach(() => {
  cleanup();
  query.data = undefined;
  query.isError = false;
  vi.clearAllMocks();
});

describe("ReminderRulesCard first paint", () => {
  it("draws the saved rules on the first render when the cache already has them", () => {
    query.data = rules("See you tomorrow at {job_time}");
    const html = renderOpen(<ReminderRulesCard businessName="Ace Plumbing" canEdit />).container.innerHTML;
    expect(html).toContain("See you tomorrow at [time]");
    expect(html).not.toContain('data-slot="skeleton"');
  });

  it("still shows the skeleton while the first read is in flight", () => {
    const html = renderOpen(<ReminderRulesCard businessName="Ace Plumbing" canEdit />).container.innerHTML;
    expect(html).toContain('data-slot="skeleton"');
  });

  it("re-seeds the draft when the server answers again", () => {
    query.data = rules("See you tomorrow");
    const view = renderOpen(<ReminderRulesCard businessName="Ace Plumbing" canEdit />);
    query.data = rules("We are on the way");
    view.rerender(<ReminderRulesCard businessName="Ace Plumbing" canEdit />);
    expect(view.container.querySelector("textarea")?.value).toBe("We are on the way");
  });
});

describe("switching a reminder on or off", () => {
  const dayBefore = { name: "The day before" };
  const saveName = { name: t("settingsMore.remindersSaveAction") };
  const TWO: ReminderRule[] = [
    { id: "r-1", offset_minutes: 1440, body: "See you {job_day}", enabled: true },
    { id: "r-2", offset_minutes: 120, body: "On our way", enabled: true },
  ];
  const card = () => renderOpen(<ReminderRulesCard businessName="Ace Plumbing" canEdit />);

  it("saves at once, folds to its row and keeps its words", async () => {
    query.data = { rules: TWO, suggested: SUGGESTED, cap: 2 };
    save.mockResolvedValue({ rules: TWO, replanned_jobs: 0 });
    const view = card();
    fireEvent.click(screen.getByRole("switch", dayBefore));

    await waitFor(() =>
      expect(save).toHaveBeenCalledWith([
        { offset_minutes: 1440, body: "See you {job_day}", enabled: false },
        { offset_minutes: 120, body: "On our way", enabled: true },
      ]),
    );
    expect([...view.container.querySelectorAll("textarea")].map((box) => box.value)).toEqual([
      "On our way",
    ]);
  });

  it("goes back when the save fails", async () => {
    query.data = { rules: TWO, suggested: SUGGESTED, cap: 2 };
    save.mockRejectedValue(new Error("offline"));
    card();
    fireEvent.click(screen.getByRole("switch", dayBefore));
    await waitFor(() =>
      expect(screen.getByRole("switch", dayBefore).getAttribute("aria-checked")).toBe("true"),
    );
  });

  it("waits for Save when words are being changed", () => {
    query.data = { rules: TWO, suggested: SUGGESTED, cap: 2 };
    const view = card();
    fireEvent.change(view.container.querySelector("textarea")!, { target: { value: "Edited" } });
    fireEvent.click(screen.getByRole("switch", { name: "2 hours before" }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", saveName)).not.toBeNull();
  });

  it("uses one that is off for another time at the limit", async () => {
    query.data = { rules: [TWO[0], { ...TWO[1], enabled: false }], suggested: SUGGESTED, cap: 2 };
    save.mockResolvedValue({ rules: TWO, replanned_jobs: 0 });
    card();
    expect(screen.queryByRole("button", { name: t("settingsMore.remindersAddAnother") })).toBeNull();
    fireEvent.keyDown(screen.getAllByRole("combobox")[1], { key: "ArrowDown" });
    const taken = screen.getByRole("option", { name: "The day before" });
    expect(taken.getAttribute("aria-disabled")).toBe("true");
    fireEvent.keyDown(screen.getByRole("option", { name: "1 hour before" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("button", saveName));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith([
        { offset_minutes: 1440, body: "See you {job_day}", enabled: true },
        { offset_minutes: 60, body: "On our way", enabled: false },
      ]),
    );
  });

  it("starts with the suggested ones, off, and nothing to save", async () => {
    query.data = { rules: [], suggested: SUGGESTED, cap: 2 };
    save.mockResolvedValue({ rules: [], replanned_jobs: 0 });
    const view = card();
    expect(screen.getAllByRole("switch").map((node) => node.getAttribute("aria-checked"))).toEqual([
      "false",
      "false",
    ]);
    expect(view.container.querySelector("textarea")).toBeNull();
    expect(screen.queryByRole("button", saveName)).toBeNull();

    fireEvent.click(screen.getByRole("switch", dayBefore));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith([SUGGESTED[0], { ...SUGGESTED[1], enabled: false }]),
    );
  });

  it("can't be pressed by somebody who may not change it", () => {
    query.data = rules("See you tomorrow", false);
    renderOpen(<ReminderRulesCard businessName="Ace Plumbing" canEdit={false} />);
    expect(screen.getByRole<HTMLButtonElement>("switch").disabled).toBe(true);
  });
});

describe("a failed load", () => {
  it("offers Try again instead of a skeleton that never ends", () => {
    query.isError = true;
    const view = renderOpen(<ReminderRulesCard businessName="Ace Plumbing" canEdit />);
    expect(view.container.querySelector('[data-slot="skeleton"]')).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t("common.retry") }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it("keeps an unsaved edit when a background refresh fails", () => {
    query.data = rules("See you tomorrow");
    const view = renderOpen(<ReminderRulesCard businessName="Ace Plumbing" canEdit />);
    fireEvent.change(view.container.querySelector("textarea")!, { target: { value: "Edited" } });
    query.isError = true;
    view.rerender(<ReminderRulesCard businessName="Ace Plumbing" canEdit />);
    expect(view.container.querySelector("textarea")?.value).toBe("Edited");
  });
});
