import { describe, expect, it } from "vitest";

import { timezoneLabel, timezoneOptions } from "./timezone-options";

describe(timezoneLabel, () => {
  it("names the zone the way people do, with a city they know", () => {
    expect(timezoneLabel("America/Los_Angeles", "en")).toBe("Pacific Time (Los Angeles)");
    expect(timezoneLabel("America/Indiana/Indianapolis", "en")).toBe(
      "Eastern Time (Indianapolis)",
    );
  });

  it("starts with a capital in French", () => {
    expect(timezoneLabel("America/Toronto", "fr-CA")).toBe("Heure de l’Est (Toronto)");
  });
});

describe(timezoneOptions, () => {
  it("offers US and Canadian zones only", () => {
    const values = timezoneOptions("America/Toronto", "en").map(({ value }) => value);
    expect(values).toContain("America/Vancouver");
    expect(values).not.toContain("Europe/Paris");
    expect(new Set(values).size).toBe(values.length);
  });

  it("keeps a stored zone from somewhere else", () => {
    expect(timezoneOptions("Europe/Paris", "en")).toContainEqual({
      value: "Europe/Paris",
      label: "Central European Time (Paris)",
    });
  });
});
