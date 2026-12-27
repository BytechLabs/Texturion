/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render as mount, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/i18n/provider";
import type { DestinationClock } from "@/lib/api/types";

import { TheirTime } from "./their-time";

/**
 * #225 — the composer's "what time is it there" line.
 *
 * The two things worth pinning are both about restraint: it appears ONLY when
 * it is quiet there (a clock on screen all day is furniture, and furniture is
 * not read), and it never claims more certainty than the rung it came from.
 */
const clock = (over: Partial<DestinationClock> = {}): DestinationClock => ({
  timezone: "America/Toronto",
  source: "area_code",
  local_hour: 21,
  quiet: true,
  ...over,
});

const render = (value: DestinationClock | null) =>
  renderToStaticMarkup(<TheirTime clock={value} contactId="ct-1" />);

afterEach(cleanup);

describe(TheirTime, () => {
  it("says nothing during the day", () => {
    // The whole design: silent when the answer would not change anything.
    expect(render(clock({ local_hour: 14, quiet: false }))).toBe("");
  });

  it("says nothing when the clock could not be resolved", () => {
    expect(render(null)).toBe("");
  });

  it("gives the hour in plain twelve-hour terms when it is quiet", () => {
    const html = render(clock({ local_hour: 21 }));
    expect(html).toContain("9pm");
    expect(html).toContain("where they are");
  });

  it("handles midnight and noon without saying 0", () => {
    expect(render(clock({ local_hour: 0 }))).toContain("12am");
    // Noon is never quiet under the default window, but Texas Sundays make it
    // reachable — and "0pm" would be the giveaway that nobody checked.
    expect(render(clock({ local_hour: 12, quiet: true }))).toContain("12pm");
  });

  it("says when the time is a guess, and links to where it is corrected", () => {
    const guessed = render(clock({ source: "area_code" }));
    expect(guessed).toContain("going by their area code");
    expect(guessed).toContain('href="/contacts/ct-1?edit=timezone"');

    // The weakest rung is our own clock, so it must not read as theirs.
    const unknown = render(clock({ source: "company" }));
    expect(unknown).toContain("at your business");
    expect(unknown).toContain('href="/contacts/ct-1?edit=timezone"');
  });

  it("sends in their morning with one press", () => {
    const onSendAt = vi.fn<(sendAtIso: string) => void>();
    mount(<TheirTime clock={clock({ source: "contact" })} contactId="ct-1" onSendAt={onSendAt} />);
    fireEvent.click(screen.getByRole("button", { name: "Send at 8am" }));
    const at = new Date(onSendAt.mock.calls[0][0]);
    expect(at.getTime()).toBeGreaterThan(Date.now());
    expect(at.toLocaleString("en-US", { timeZone: "America/Toronto", hour: "numeric" })).toBe("8 AM");
  });

  it("offers no correction for a time somebody set, or to somebody who can't edit", () => {
    const set = render(clock({ source: "contact" }));
    expect(set).toContain("where they are.");
    expect(set).not.toContain("href");

    expect(renderToStaticMarkup(<TheirTime clock={clock()} contactId={null} />)).not.toContain("href");
  });

  it.each([
    ["area_code", "là-bas, d&#x27;après son indicatif régional."],
    ["contact", "là-bas."],
    ["company", "à votre entreprise."],
  ] as const)("renders the %s clock in Canadian French", (source, ending) => {
    const html = renderToStaticMarkup(
      <LocaleProvider userLocale="fr-CA">
        <TheirTime clock={clock({ source })} contactId="ct-1" />
      </LocaleProvider>,
    );
    expect(html).toMatch(/Il est environ 21\s+h /);
    expect(html).toContain(ending);
    expect(html).toMatch(/Envoyer à 8\s+h/);
  });
});
