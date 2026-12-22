/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTranslate } from "@/i18n/translate";
import type { ReminderRule } from "@/lib/api/appointment-reminders";
import { ReminderRulesCard } from "./reminder-rules-card";

const query: {
  data: { rules: ReminderRule[]; suggested: []; cap: number } | undefined;
  isError: boolean;
} = { data: undefined, isError: false };
const save = vi.fn();
const refetch = vi.fn();
const t = makeTranslate("en");

vi.mock("@/lib/api/appointment-reminders", () => ({
  useReminderRules: () => ({ ...query, refetch }),
  useSaveReminderRules: () => ({ mutateAsync: save, isPending: false }),
}));


function rules(body: string) {
  return {
    rules: [{ id: "r-1", offset_minutes: 1440, body, enabled: true }],
    suggested: [] as [],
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
    query.data = rules("See you tomorrow at {time}");
    const html = renderToStaticMarkup(<ReminderRulesCard canEdit />);
    expect(html).toContain("See you tomorrow at {time}");
    expect(html).not.toContain('data-slot="skeleton"');
  });

  it("still shows the skeleton while the first read is in flight", () => {
    const html = renderToStaticMarkup(<ReminderRulesCard canEdit />);
    expect(html).toContain('data-slot="skeleton"');
  });

  it("re-seeds the draft when the server answers again", () => {
    query.data = rules("See you tomorrow");
    const view = render(<ReminderRulesCard canEdit />);
    query.data = rules("We are on the way");
    view.rerender(<ReminderRulesCard canEdit />);
    expect(view.container.querySelector("textarea")?.value).toBe("We are on the way");
  });
});

describe("turning reminders off", () => {
  const removeName = /^Remove the/;

  it("offers Save after the last reminder is removed, and sends an empty list", async () => {
    query.data = rules("See you tomorrow");
    save.mockResolvedValue({ rules: [], replanned_jobs: 0 });
    render(<ReminderRulesCard canEdit />);

    fireEvent.click(screen.getByRole("button", { name: removeName }));
    expect(screen.queryByText(t("settingsMore.remindersRemovedUnsaved"))).not.toBeNull();
    expect(screen.queryByText(t("settingsMore.remindersOffBody"))).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: t("settingsMore.remindersSaveAction") }));
    await waitFor(() => expect(save).toHaveBeenCalledWith([]));
  });

  it("brings the reminder back on Discard", () => {
    query.data = rules("See you tomorrow");
    const view = render(<ReminderRulesCard canEdit />);
    fireEvent.click(screen.getByRole("button", { name: removeName }));
    fireEvent.click(screen.getByRole("button", { name: t("settingsMore.discard") }));
    expect(view.container.querySelector("textarea")?.value).toBe("See you tomorrow");
  });

  it("shows no Save when reminders are already off", () => {
    query.data = { rules: [], suggested: [], cap: 2 };
    render(<ReminderRulesCard canEdit />);
    expect(screen.queryByText(t("settingsMore.remindersOffBody"))).not.toBeNull();
    expect(screen.queryByRole("button", { name: t("settingsMore.remindersSaveAction") })).toBeNull();
  });
});

describe("a failed load", () => {
  it("offers Try again instead of a skeleton that never ends", () => {
    query.isError = true;
    const view = render(<ReminderRulesCard canEdit />);
    expect(view.container.querySelector('[data-slot="skeleton"]')).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t("common.retry") }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it("keeps an unsaved edit when a background refresh fails", () => {
    query.data = rules("See you tomorrow");
    const view = render(<ReminderRulesCard canEdit />);
    fireEvent.change(view.container.querySelector("textarea")!, { target: { value: "Edited" } });
    query.isError = true;
    view.rerender(<ReminderRulesCard canEdit />);
    expect(view.container.querySelector("textarea")?.value).toBe("Edited");
  });
});
