/** @vitest-environment happy-dom */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TRANSLATED_PAGES } from "@/lib/marketing/translated-pages";
import { LanguageSwitch } from "./language-switch";

/**
 * D138 Rule 6 — the switcher offers only what exists, and goes to the page you
 * were reading.
 *
 * Two failures it exists to prevent, both of which are worse than having no
 * switcher at all:
 *
 * - **Offering French on a page with none.** The next click is a 404 under
 *   Rule 4, so the control would be a promise the site immediately breaks.
 * - **Bouncing to the front page.** Somebody on `/fr/contact` who switches
 *   wants `/contact`. Landing them on `/` throws away what they were reading
 *   and makes them find it again in a language they just told us they prefer.
 */

const route = { segments: ["contact"] };
vi.mock(import("next/navigation"), () => ({
  useSelectedLayoutSegments: () => route.segments,
  usePathname: () => "/",
}));

afterEach(cleanup);

describe("the language switch", () => {
  it("offers French on a page that has French", () => {
    route.segments = ["contact"];
    render(<LanguageSwitch />);
    const link = screen.getByRole("link", { name: "Français" });
    expect(link.getAttribute("href")).toBe("/fr/contact");
  });

  it("offers English from the French page, back to the same page", () => {
    route.segments = ["fr", "contact"];
    render(<LanguageSwitch />);
    const link = screen.getByRole("link", { name: "English" });
    // Not "/" — the whole point of the rule.
    expect(link.getAttribute("href")).toBe("/contact");
  });

  it("renders nothing at all where there is no translation", () => {
    // Absent rather than disabled: a greyed-out toggle tells a Quebec reader
    // the French exists and they are not allowed it.
    //
    // The path is checked against the registry rather than assumed. This said
    // "/pricing" until /pricing was translated, at which point a passing test
    // turned into a failing one because the work succeeded.
    const untranslated = "/a-page-that-does-not-exist";
    expect(
      TRANSLATED_PAGES.some((page) => page.en === untranslated),
      "pick a path the registry does not carry",
    ).toBe(false);
    route.segments = [untranslated.slice(1)];
    const { container } = render(<LanguageSwitch />);
    expect(container.innerHTML).toBe("");
  });

  it("distinguishes the homepage from the blog served at the same pathname", () => {
    route.segments = [];
    const { rerender } = render(<LanguageSwitch />);
    expect(screen.getByRole("link").getAttribute("href")).toBe("/fr");

    route.segments = ["blog"];
    rerender(<LanguageSwitch />);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("names the destination language in that language", () => {
    // "Français" is the only word on an English page a French reader is
    // guaranteed to understand, which is the whole reason it is not "French".
    route.segments = ["contact"];
    render(<LanguageSwitch />);
    expect(screen.queryByText("French")).toBeNull();
    expect(screen.getByText("Français")).toBeInstanceOf(Element);
  });

  it("marks the link's own language so it is pronounced correctly", () => {
    // The label is in a different language from the page around it. Without
    // `lang`, a screen reader says "Français" with an English voice — the one
    // word on the page that has to be right to be useful.
    route.segments = ["contact"];
    render(<LanguageSwitch />);
    const link = screen.getByRole("link", { name: "Français" });
    expect(link.getAttribute("lang")).toBe("fr-CA");
    expect(link.getAttribute("hreflang")).toBe("fr-CA");
  });
});
