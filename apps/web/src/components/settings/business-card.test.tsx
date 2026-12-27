/**
 * @vitest-environment happy-dom
 *
 * The workspace's name, time zone and language of automatic texts.
 *
 * "Language" on a settings screen reads as the language of the app, and this
 * one changes only what customers receive (#228), so the name has to say so.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BusinessCard } from "./business-card";

const { mutate } = vi.hoisted(() => ({ mutate: vi.fn() }));

vi.mock("@/lib/api/companies", () => ({
  useUpdateCompany: () => ({ isPending: false, mutate }),
}));

beforeEach(() => mutate.mockReset());
afterEach(cleanup);

function draw(over: Record<string, unknown> = {}) {
  const company = {
    name: "Reed Roofing",
    timezone: "America/Los_Angeles",
    locale: "en",
    ...over,
  } as never;
  return render(<BusinessCard company={company} />);
}

describe(BusinessCard, () => {
  it("offers to save the name only once it differs", () => {
    draw();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();

    fireEvent.change(screen.getByLabelText("Business name"), {
      target: { value: " Reed & Sons " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(mutate).toHaveBeenCalledWith({ name: "Reed & Sons" }, expect.anything());
  });

  it("does not save an empty name", () => {
    draw();
    fireEvent.change(screen.getByLabelText("Business name"), { target: { value: " " } });
    expect(screen.getByRole("button", { name: "Save" }).hasAttribute("disabled")).toBe(true);
  });

  it("names the time zone in words", () => {
    draw();
    expect(screen.getByRole("combobox").textContent).toBe("Pacific Time (Los Angeles)");
  });

  it("shows both languages with the current one chosen", () => {
    draw({ locale: "fr-CA" });
    expect(screen.getAllByRole("radio").map((radio) => radio.textContent)).toEqual([
      "English",
      "Français (Canada)",
    ]);
    expect(screen.getByRole("radio", { checked: true }).textContent).toBe(
      "Français (Canada)",
    );
  });

  it("saves the language when it is chosen", () => {
    draw();
    fireEvent.click(screen.getByRole("radio", { name: "Français (Canada)" }));
    expect(mutate).toHaveBeenCalledWith({ locale: "fr-CA" }, expect.anything());
  });

  it("says the language is for automatic texts, and that written ones stay as they are", () => {
    const text = draw().container.textContent;
    expect(text).toContain("Language of automatic texts");
    expect(text).toContain("Messages you wrote yourself are never translated");
  });
});
