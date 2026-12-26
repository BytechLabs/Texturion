/** @vitest-environment happy-dom */
import { WHATS_NEW } from "@loonext/shared";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import WhatsNewSettingsPage from "./page";

const DAY_BEFORE_LAST = vi.hoisted(() => ({ current: "" }));
vi.mock("@/lib/api/companies", () => ({
  useCompany: () => ({ data: { created_at: DAY_BEFORE_LAST.current } }),
}));

beforeEach(() => {
  localStorage.clear();
  // Everything but the newest day was there when they joined.
  DAY_BEFORE_LAST.current =
    WHATS_NEW.find((entry) => entry.date !== WHATS_NEW[0].date)?.date ?? WHATS_NEW[0].date;
});
afterEach(cleanup);

describe(WhatsNewSettingsPage, () => {
  it("names each day once, and marks the one that is new", () => {
    render(<WhatsNewSettingsPage />);
    const days = new Set(WHATS_NEW.map((entry) => entry.date));
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(days.size);
    expect(screen.getAllByText("New")).toHaveLength(1);
  });

  it("makes a whole row the link, only where there is somewhere to go", () => {
    render(<WhatsNewSettingsPage />);
    const links = screen
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"))
      .filter((href) => href !== "/settings");
    expect(links).toEqual(WHATS_NEW.flatMap((entry) => entry.href ?? []));
  });
});
