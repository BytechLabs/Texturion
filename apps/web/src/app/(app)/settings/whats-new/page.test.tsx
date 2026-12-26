/** @vitest-environment happy-dom */
import { WHATS_NEW } from "@loonext/shared";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readWhatsNewSeen } from "@/lib/whats-new/seen";

import WhatsNewSettingsPage from "./page";

beforeEach(() => localStorage.clear());
afterEach(cleanup);

const showOlder = () => fireEvent.click(screen.getByRole("button", { name: "Show older" }));
const links = () =>
  screen
    .getAllByRole("link")
    .map((link) => link.getAttribute("href"))
    .filter((href) => href !== "/settings");
const linksOf = (entries: typeof WHATS_NEW) => entries.flatMap((entry) => entry.href ?? []);

describe(WhatsNewSettingsPage, () => {
  it("names each day once, and counts as seen", () => {
    render(<WhatsNewSettingsPage />);
    showOlder();
    const days = new Set(WHATS_NEW.map((entry) => entry.date));
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(days.size);
    expect(readWhatsNewSeen()).not.toBeNull();
  });

  it("shows the latest five, and the rest on request", () => {
    render(<WhatsNewSettingsPage />);
    expect(links()).toEqual(linksOf(WHATS_NEW.slice(0, 5)));
    showOlder();
    expect(links()).toEqual(linksOf(WHATS_NEW));
    expect(screen.queryByRole("button", { name: "Show older" })).toBeNull();
  });
});
