import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  CLEANERS_SCRIPT, cleanersScript, CONTRACTORS_SCRIPT, contractorsScript, HVAC_SCRIPT, hvacScript,
  LANDSCAPERS_SCRIPT, landscapersScript, PLUMBERS_SCRIPT, plumbersScript, SALONS_SCRIPT, salonsScript,
} from './scripts';
import type { TradeScript } from './scripts';
import { SavedRepliesPicker } from "./saved-replies-picker";
import { TradeThread } from "./trade-thread";

/** Each trade's own conversation, and the minute it turns on. */
const SCRIPTS: [string, TradeScript, string][] = [
  ["plumbers", PLUMBERS_SCRIPT, "9:04 PM"],
  ["hvac", HVAC_SCRIPT, "6:48 AM"],
  ["landscapers", LANDSCAPERS_SCRIPT, "7:15 AM"],
  ["cleaners", CLEANERS_SCRIPT, "5:56 PM"],
  ["salons", SALONS_SCRIPT, "11:20 AM"],
  ["contractors", CONTRACTORS_SCRIPT, "8:02 AM"],
];

describe("the conversation on each trade page", () => {
  it.each(SCRIPTS)("%s turns on its own minute", (_trade, script, minute) => {
    expect(script.beats.flatMap((beat) => ("time" in beat ? [beat.time] : []))).toContain(minute);
  });

  it("keeps the crew note distinct from both directions of customer messages", () => {
    const en = renderToStaticMarkup(<TradeThread script={plumbersScript("en")} />);
    const fr = renderToStaticMarkup(<TradeThread script={plumbersScript("fr-CA")} locale="fr-CA" />);
    expect(en).toContain("Private note from Priya");
    expect(fr).toContain("Priya a laissé une note privée");
    for (const html of [en, fr]) {
      expect(html).toContain("bg-app-bubble-in");
      expect(html).toContain("bg-app-note");
      expect(html).toContain("text-app-note-ink");
      expect(html).toContain("app-bubble-out");
      expect(html).not.toContain("{name}");
    }
  });

  it.each([
    [cleanersScript, "17 h 56"],
    [contractorsScript, "8 h 02"],
    [hvacScript, "6 h 48"],
    [landscapersScript, "7 h 15"],
    [plumbersScript, "21 h 04"],
    [salonsScript, "11 h 20"],
  ])("renders Canadian French clocks in the trade example", (script, time) => {
    const thread = renderToStaticMarkup(<TradeThread script={script("fr-CA")} locale="fr-CA" />);

    expect(thread).toContain(time);
    expect(thread).not.toMatch(/\d{1,2}:\d{2} [AP]M/);
  });

  it.each([
    [plumbersScript, "drain", "Backed-up floor drain", "Drain de plancher qui refoule"],
    [hvacScript, "thermostat", "Thermostat error E4", "Erreur E4 au thermostat"],
  ] as const)("pairs the customer photo with its description in both languages", (script, file, en, fr) => {
    for (const locale of ["en", "fr-CA"] as const) {
      const thread = renderToStaticMarkup(<TradeThread script={script(locale)} locale={locale} />);
      const label = locale === "en" ? en : fr;
      expect(thread).toContain(`role="img" aria-label="${label}"`);
      const photo = /<img[^>]*>/.exec(thread)?.[0];
      expect(photo).toContain(`src="/site/${file}.webp"`);
      expect(photo).toContain('alt=""');
      expect(photo).toContain('loading="lazy"');
    }
  });

  it("has its own customer, number and person answering", () => {
    for (const own of [
      (script: TradeScript) => script.contact.name,
      (script: TradeScript) => script.contact.number,
      (script: TradeScript) => script.assignee,
    ]) {
      expect(new Set(SCRIPTS.map(([, script]) => own(script))).size).toBe(SCRIPTS.length);
    }
  });

  it.each(SCRIPTS)("%s is a picture: app colours only, and nothing to press", (_trade, script) => {
    const html = renderToStaticMarkup(<TradeThread script={script} />);
    expect(html).not.toContain("--fr-");
    expect(html).not.toMatch(/<(button|input|textarea|select|a) /);
  });

  it("the saved replies are a picture too", () => {
    const html = renderToStaticMarkup(
      <SavedRepliesPicker replies={[{ name: "On my way", text: "On my way." }]} />,
    );
    expect(html).not.toContain("--fr-");
    expect(html).not.toMatch(/<(button|input|textarea|select|a) /);
  });
});
