/** @vitest-environment happy-dom */
import { NOTIFICATION_CATEGORIES } from "@loonext/shared";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { NotificationPrefs } from "@/lib/api/types";

import { PushTimingRows } from "./push-timing-rows";

const EVERYTHING_AT_ONCE: NotificationPrefs = {
  email_enabled: true,
  push_enabled: true,
  quiet_from: null,
  quiet_to: null,
  quiet_timezone: null,
  delivery: {},
  batch_window_minutes: null,
  summary_at: null,
};

const onNever = vi.fn();
beforeEach(() => onNever.mockReset());
afterEach(cleanup);

function show(over: Partial<NotificationPrefs> = {}) {
  const onSave = vi.fn();
  render(
    <PushTimingRows
      prefs={{ ...EVERYTHING_AT_ONCE, ...over }}
      onSave={onSave}
      onNever={onNever}
    />,
  );
  return onSave;
}

const openChoices = () =>
  fireEvent.click(screen.getByRole("button", { name: /When they arrive/ }));

const allSetTo = (mode: string) =>
  Object.fromEntries(NOTIFICATION_CATEGORIES.map((category) => [category, mode]));

describe(PushTimingRows, () => {
  it("is one row with the current choice", () => {
    show({ delivery: allSetTo("batched"), batch_window_minutes: 30 });
    expect(screen.getByRole("button", { name: /When they arrive/ }).textContent).toContain("Grouped up");
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByText("Group them every")).toBeNull();
    openChoices();
    expect(screen.getByText("Group them every")).toBeDefined();
  });

  it("asks one question, and does not list the nine kinds", () => {
    show();
    openChoices();
    expect(screen.getAllByRole("radio")).toHaveLength(5);
    expect(screen.getByRole("radio", { name: /Straight away/ }).getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByText("Voicemails")).toBeNull();
  });

  it("says that emergencies don't wait only where something waits", () => {
    show();
    openChoices();
    const saysSo = screen
      .getAllByRole("radio")
      .filter((choice) => /Emergencies don't wait|except emergencies/.test(choice.textContent ?? ""));
    expect(saysSo.map((choice) => choice.textContent)).toEqual([
      expect.stringContaining("Grouped up"),
      expect.stringContaining("Once a day"),
    ]);
  });

  it("sets every kind at once, with the window filled in", () => {
    const onSave = show();
    openChoices();
    fireEvent.click(screen.getByRole("radio", { name: /Grouped up/ }));
    expect(onSave).toHaveBeenCalledWith({
      ...EVERYTHING_AT_ONCE,
      delivery: allSetTo("batched"),
      batch_window_minutes: 15,
    });
  });

  it("fills in a time when everything waits for the daily summary", () => {
    const onSave = show();
    openChoices();
    fireEvent.click(screen.getByRole("radio", { name: /Once a day/ }));
    expect(onSave).toHaveBeenCalledWith({
      ...EVERYTHING_AT_ONCE,
      delivery: allSetTo("summary"),
      summary_at: "17:00",
    });
  });

  it("goes back to straight away by clearing every kind and the window", () => {
    const onSave = show({ delivery: allSetTo("batched"), batch_window_minutes: 30 });
    openChoices();
    fireEvent.click(screen.getByRole("radio", { name: /Straight away/ }));
    expect(onSave).toHaveBeenCalledWith(EVERYTHING_AT_ONCE);
  });

  it("lists the kinds for somebody who asks, without saving anything", () => {
    const onSave = show();
    openChoices();
    fireEvent.click(screen.getByRole("radio", { name: /Different for each kind/ }));
    expect(screen.getByText("Voicemails")).toBeDefined();
    expect(screen.getByText("Missed calls")).toBeDefined();
    expect(onSave).not.toHaveBeenCalled();
    // Last, so its lists are right under it.
    expect(screen.getAllByRole("radio").at(-1)?.textContent).toContain("Different for each kind");
  });

  it("turns push off everywhere with Never, and any other choice turns it back on", () => {
    const onSave = show();
    openChoices();
    fireEvent.click(screen.getByRole("radio", { name: /^Never/ }));
    expect(onNever).toHaveBeenCalledOnce();
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.queryByRole("radio")).toBeNull();

    cleanup();
    const onSaveAgain = show({ push_enabled: false });
    openChoices();
    expect(screen.getByRole("radio", { name: /^Never/ }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: /Straight away/ }));
    expect(onSaveAgain).toHaveBeenCalledWith(EVERYTHING_AT_ONCE);
  });

  it("opens on the list when the kinds already differ", () => {
    show({ delivery: { voicemails: "summary" }, summary_at: "17:00" });
    openChoices();
    expect(screen.getByRole("radio", { name: /Different for each kind/ }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Voicemails")).toBeDefined();
  });

  it("offers no switch for a daily summary that notifications are waiting for", () => {
    show({ delivery: { voicemails: "summary" }, summary_at: "17:00" });
    expect(screen.queryByRole("switch", { name: "Daily summary" })).toBeNull();
    expect(screen.getByLabelText("Time of your daily summary")).toHaveProperty("value", "17:00");
  });

  it("turns the daily summary on at five, and off", () => {
    const onSave = show();
    expect(screen.queryByLabelText("Time of your daily summary")).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "Daily summary" }));
    expect(onSave).toHaveBeenCalledWith({ ...EVERYTHING_AT_ONCE, summary_at: "17:00" });

    cleanup();
    const onSaveOff = show({ summary_at: "18:30" });
    fireEvent.click(screen.getByRole("switch", { name: "Daily summary" }));
    expect(onSaveOff).toHaveBeenCalledWith({ ...EVERYTHING_AT_ONCE, summary_at: null });
  });

  it("fills quiet hours in, in the reader's own time zone", () => {
    const onSave = show();
    fireEvent.click(screen.getByRole("switch", { name: "Quiet hours" }));
    expect(onSave).toHaveBeenCalledWith({
      ...EVERYTHING_AT_ONCE,
      quiet_from: "22:00",
      quiet_to: "07:00",
      quiet_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
  });

  it("saves a time once it is finished, not on every digit", () => {
    const onSave = show({ quiet_from: "22:00", quiet_to: "07:00", quiet_timezone: "America/Toronto" });
    const from = screen.getByLabelText("Quiet from");
    fireEvent.change(from, { target: { value: "01:00" } });
    fireEvent.change(from, { target: { value: "21:30" } });
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.blur(from);
    expect(onSave).toHaveBeenCalledOnce();
    expect(onSave.mock.calls[0][0]).toMatchObject({ quiet_from: "21:30", quiet_to: "07:00" });
  });

  it("puts the saved time back when the field is cleared", () => {
    const onSave = show({ quiet_from: "22:00", quiet_to: "07:00" });
    const from = screen.getByLabelText("Quiet from");
    fireEvent.change(from, { target: { value: "" } });
    fireEvent.blur(from);
    expect(from).toHaveProperty("value", "22:00");
    expect(onSave).not.toHaveBeenCalled();
  });
});
