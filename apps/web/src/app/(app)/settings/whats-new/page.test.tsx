/** @vitest-environment happy-dom */
import { WHATS_NEW } from "@loonext/shared";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readWhatsNewSeen } from "@/lib/whats-new/seen";

import WhatsNewSettingsPage from "./page";

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe(WhatsNewSettingsPage, () => {
  it("names each day once, and counts as seen", () => {
    render(<WhatsNewSettingsPage />);
    const days = new Set(WHATS_NEW.map((entry) => entry.date));
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(days.size);
    expect(readWhatsNewSeen()).not.toBeNull();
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
