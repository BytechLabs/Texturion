import { describe, expect, it } from "vitest";

import {
  addressFromAnswer,
  FRONT_DESK_DEFAULT_QUESTIONS,
  frontDeskAsksBack,
  frontDeskDefaultText,
  frontDeskProblem,
  frontDeskQuestions,
  frontDeskStops,
  mentionsStreet,
  nameFromAnswer,
} from "./front-desk";
import { copyFor, LOCALES } from "./locale";
import { estimateSegments } from "./segments";

describe("the questions", () => {
  it("starts with two, and keeps the owner's own", () => {
    expect(frontDeskQuestions(null)).toEqual(FRONT_DESK_DEFAULT_QUESTIONS);
    expect(frontDeskQuestions([])).toEqual(FRONT_DESK_DEFAULT_QUESTIONS);
    expect(frontDeskQuestions([{ kind: "other", text: " Gas or electric? " }, { kind: "name", text: null }]))
      .toEqual([{ kind: "other", text: "Gas or electric?" }, { kind: "name", text: null }]);
  });

  it("drops what it can't ask", () => {
    expect(frontDeskQuestions([{ kind: "other", text: null }, { kind: "gate", text: "Code?" }, 4, { kind: "photo", text: null }]))
      .toEqual([{ kind: "photo", text: null }]);
    expect(frontDeskQuestions(Array.from({ length: 5 }, () => ({ kind: "other", text: "Which floor?" })))).toHaveLength(3);
  });

  it.each(LOCALES)("asks in one text message in %s", (locale) => {
    for (const kind of ["address", "photo", "name"] as const) {
      expect(frontDeskProblem(frontDeskDefaultText(kind, locale) ?? "")).toBeNull();
    }
    expect(estimateSegments(copyFor(locale).frontDeskThanks.replace("{business_name}", "Brightside Plumbing and Heating")).segments).toBe(1);
  });

  it("refuses what wouldn't be one plain question", () => {
    expect(frontDeskProblem("  ")).toBe("empty");
    expect(frontDeskProblem("Fill in brightside.example/form")).toBe("link");
    expect(frontDeskProblem("See https://example.com")).toBe("link");
    expect(frontDeskProblem("Hi {first_name}, where is it?")).toBe("field");
    expect(frontDeskProblem("a".repeat(160))).toBeNull();
    expect(frontDeskProblem("a".repeat(161))).toBe("long");
    // One ê makes a text message hold 70 characters.
    expect(frontDeskProblem(`ê${"a".repeat(70)}`)).toBe("long");
  });
});

describe("when it leaves it to a person", () => {
  it.each([
    "Basement flooding, URGENT", "please stop texting me", "who is this", "Who's this", "wrong number", "how did you get my number",
    "C'est qui", "mauvais numero",
  ])("stops at %j", (body) => {
    expect(frontDeskStops(body)).toBe(true);
  });

  it.each(["I smell gas", "there's a gas leak", "fire in the kitchen", "Smoke is coming out of the panel", "Ça sent le gaz ici", "Il y a de la fumée"])("leaves danger to a person: %j", (body) => {
    expect(frontDeskStops(body)).toBe(true);
  });

  it("uses the workspace's own emergency words", () => {
    expect(frontDeskStops("we need you ASAP", ["ASAP"])).toBe(true);
    expect(frontDeskStops("we need you ASAP")).toBe(false);
  });

  it.each(["My shower valve is leaking", "12 Elm St", "Dana Lee", "The one who is home is my son", "Quote for a gas stove", "Can you fit a smoke detector", "Our fireplace needs a new flue"])("goes on after %j", (body) => {
    expect(frontDeskStops(body)).toBe(false);
  });

  it("stops at a question back or a long story", () => {
    expect(frontDeskAsksBack("How much is it?")).toBe(true);
    expect(frontDeskAsksBack("a".repeat(301))).toBe(true);
    expect(frontDeskAsksBack("12 Elm St")).toBe(false);
  });
});

describe("a name", () => {
  it.each([
    ["Dana Lee", "Dana Lee"], ["It's Dana", "Dana"], ["my name is Dana Lee.", "Dana Lee"], ["Je m'appelle Élodie Roy", "Élodie Roy"],
    ["Jean-Luc O’Neil", "Jean-Luc O’Neil"],
  ])("%j is %j", (body, name) => {
    expect(nameFromAnswer(body)).toBe(name);
  });

  it.each([
    "Loonext: sign in again at loonext.example", "Dana\nLee", "Dana 2", "dana@example.com", "call me please", "yes", "no", "Dana\u202Eeel",
    "Dana\u200B", "I don't want to say that", "12 Elm St", "", "a".repeat(61), "www.example.com", "+1 416 555 0123", "Loonext Security",
  ])("%j is not one", (body) => {
    expect(nameFromAnswer(body)).toBeNull();
  });
});

describe("an address", () => {
  it.each([
    ["12 Elm St", "12 Elm St"], ["My address is 12 Elm St, Toronto M4C 1A1", "12 Elm St, Toronto M4C 1A1"], ["it's 4B-1200 King", "4B-1200 King"],
    ["123, rue Principale", "123, rue Principale"], ["c'est au 45 chemin du Lac", "45 chemin du Lac"], ["Unit 5, 88 Queen", "Unit 5, 88 Queen"], ["the blue house, 12 Elm Street", "the blue house, 12 Elm Street"],
    ["12 Elm St, Fresno CA 93650-1234", "12 Elm St, Fresno CA 93650-1234"],
  ])("%j is %j", (body, address) => {
    expect(addressFromAnswer(body)).toBe(address);
  });

  it.each([
    "I'll tell you later", "come at 5", "after 5 pm", "in 2 days", "12 Elm St\nring twice", "12 Elm St see maps.example/x", "12", `12 ${"a".repeat(200)}`,
    "12 Elm\u202E St", "my card is 4111 1111 1111 1111 exp 12/29", "SIN 123 456 789", "gate code 4455 blue door", "4111-1111-1111-1111 expires soon",
    "12 Elm St 123 456 789", "4111 1111, 1111 1111 exp 12/29", "12 Elm St card 4111.1111.1111.1111",
  ])("%j is not one", (body) => {
    expect(addressFromAnswer(body)).toBeNull();
  });
});

describe("where it is was said already", () => {
  it.each(["Leaking shower at 12 Elm St", "12 Elm Street please", "Fuite au 45 rue Principale", "1200 King St W, unit 5"])("%j", (body) => {
    expect(mentionsStreet(body)).toBe(true);
  });
  it.each(["2 bathrooms need tiles", "My shower valve is leaking", "Around 5 or 6 pm works best", "3 trucks way too big", "2 cars in the drive", "2 leaks at my place"])("not in %j", (body) => {
    expect(mentionsStreet(body)).toBe(false);
  });
});
