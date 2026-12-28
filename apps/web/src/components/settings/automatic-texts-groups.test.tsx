/**
 * @vitest-environment happy-dom
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CompanyView } from "@/lib/api/types";
import { AutomaticTextsGroups } from "./automatic-texts-groups";
import { announceSettingsAnchor } from "./settings-search";

const { save } = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/settings/automatic-texts",
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/lib/api/companies", () => ({
  useUpdateCompany: () => ({ isPending: false, mutate: save }),
}));

const MORE = { name: "More options" };
const HOLDS = "If the customer replies first";
const WAITS = "How long texts wait";

function open(company: Partial<CompanyView> = {}, canEdit = true) {
  return render(
    <AutomaticTextsGroups
      company={{ name: "Ace Plumbing", ...company } as CompanyView}
      canEdit={canEdit}
    />,
  );
}

beforeEach(() => save.mockReset());
afterEach(cleanup);

describe("asking how it went after a task", () => {
  it("shows the text a customer gets, with the business named", () => {
    open({ rating_ask_enabled: true });
    expect(screen.queryByText(/Thanks for having Ace Plumbing out/)).not.toBeNull();
  });

  it("is off, with its timing away, until somebody turns it on (D316)", () => {
    open();
    expect(screen.queryByLabelText("Wait before asking")).toBeNull();
    expect(screen.queryByText(/Thanks for having/)).toBeNull();
  });

  it("saves the one setting that changed", () => {
    open();
    fireEvent.click(screen.getByRole("switch", { name: "Ask how it went after a task" }));
    expect(save.mock.calls[0][0]).toEqual({ rating_ask_enabled: true });
  });
});

describe("more options", () => {
  it("stay folded away while everything there is at its default", () => {
    open();
    expect(screen.queryByText(HOLDS)).toBeNull();
    fireEvent.click(screen.getByRole("button", MORE));
    expect(screen.queryByText(HOLDS)).not.toBeNull();
    expect(screen.queryByText(WAITS)).not.toBeNull();
  });

  it("are open once somebody has changed one of them", () => {
    open({ hold_rating_ask_on_reply: false });
    const holding = screen.getByRole("switch", { name: "Hold asking how it went" });
    expect(holding.getAttribute("aria-checked")).toBe("false");
  });

  it("open when a search result asks for a card inside them", () => {
    open();
    act(() => announceSettingsAnchor("auto-text-wait"));
    expect(screen.queryByText(WAITS)).not.toBeNull();
  });

  it("stay folded away for a search result that is not in them", () => {
    open();
    act(() => announceSettingsAnchor("away-reply"));
    expect(screen.queryByText(WAITS)).toBeNull();
  });

  it("read an older server's missing holds as on", () => {
    open({ rating_ask_enabled: true });
    fireEvent.click(screen.getByRole("button", MORE));
    for (const control of screen.getAllByRole("switch")) {
      expect(control.getAttribute("aria-checked")).toBe("true");
    }
  });

  it("can't be changed by someone who may only look", () => {
    open({ reminder_expiry_hours: 3 }, false);
    for (const control of screen.getAllByRole("switch")) {
      expect((control as HTMLButtonElement).disabled).toBe(true);
    }
  });
});
