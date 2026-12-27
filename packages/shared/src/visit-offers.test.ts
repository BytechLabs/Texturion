import { describe, expect, it } from "vitest";

import { estimateSegments } from "./index";
import { parsePickedNumber, visitOfferTexts } from "./visit-offers";

const toronto = { businessName: " Brightside Plumbing ", timeZone: "America/Toronto", businessTimeZone: "America/Toronto" };
const startsAt = ["2027-01-05T13:00:00Z", "2027-01-06T18:00:00Z", "2027-01-08T14:30:00Z"];

describe("the texts about times a customer can pick", () => {
  it("numbers the times and confirms one in the same words", () => {
    const { text, booked } = visitOfferTexts({ ...toronto, locale: "en", startsAt });
    expect(text).toBe(
      "Brightside Plumbing: when can we come by? Reply with the number that suits you.\n" +
      "1: Tue, Jan 5 at 8:00 AM\n2: Wed, Jan 6 at 1:00 PM\n3: Fri, Jan 8 at 9:30 AM",
    );
    expect(booked[1]).toBe(
      "You're booked with Brightside Plumbing for Wednesday, January 6 at 1:00 PM. Reply here if you need a different time.",
    );
    expect(estimateSegments(text)).toMatchObject({ segments: 1 });
  });

  it("speaks French to a customer who reads French", () => {
    const { text, booked } = visitOfferTexts({ ...toronto, locale: "fr-CA", startsAt: startsAt.slice(0, 2) });
    expect(text).toBe(
      "Brightside Plumbing : quand pouvons-nous passer? Répondez avec le numéro de votre choix.\n" +
      "1: mar. 5 janv. à 8 h 00\n2: mer. 6 janv. à 13 h 00",
    );
    expect(booked[0]).toContain("est le mardi 5 janvier à 8 h 00.");
    expect(estimateSegments(text).segments).toBeLessThanOrEqual(2);
  });

  it("says why it asks when the work comes back", () => {
    const opening = (every: number, unit: "week" | "month" | "year", locale: "en" | "fr-CA" = "en") =>
      visitOfferTexts({ ...toronto, locale, startsAt, comesBack: { every, unit } }).text.split("\n")[0];
    expect(opening(1, "year")).toBe("Brightside Plumbing: it's time for your yearly visit. Reply with the number that suits you.");
    expect(opening(12, "month")).toContain("your yearly visit.");
    expect(opening(6, "month")).toContain("it's time for your 6-month visit.");
    expect(opening(2, "week")).toContain("it's time for your next visit.");
    expect(opening(1, "year", "fr-CA")).toBe(
      "Brightside Plumbing : c'est le moment de votre visite annuelle. Répondez avec le numéro de votre choix.",
    );
    expect(opening(3, "month", "fr-CA")).toContain("votre visite trimestrielle.");
  });

  it("names the time zone when the business is on another clock", () => {
    const { text, booked } = visitOfferTexts({ ...toronto, locale: "en", startsAt, timeZone: "America/Chicago" });
    expect(text).toContain("1: Tue, Jan 5 at 7:00 AM, Central Time");
    expect(booked[0]).toContain("Tuesday, January 5 at 7:00 AM, Central Time");
  });

  it("keeps the hour people see when the clocks change in between", () => {
    const { text } = visitOfferTexts({ ...toronto, locale: "en", startsAt: ["2027-03-12T14:00:00Z", "2027-03-15T13:00:00Z"] });
    expect(text).toContain("1: Fri, Mar 12 at 9:00 AM\n2: Mon, Mar 15 at 9:00 AM");
  });
});

describe("a text that is a number", () => {
  it.each([["2", 2], [" 2. ", 2], ["#3", 3], ["Option 1", 1], ["choix 2!", 2], ["2\uFE0F\u20E3", 2], ["5", 5]])("%s", (body, number) => {
    expect(parsePickedNumber(body)).toBe(number);
  });

  it.each(["2 bathrooms", "No 2", "no. 2", "1 pm?", "1pm", "2?", "12", "1 or 2", "0", "6", "yes", "", "2/5", "1\n2"])("leaves %s to a person", (body) => {
    expect(parsePickedNumber(body)).toBeNull();
  });
});
