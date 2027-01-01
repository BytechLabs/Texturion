import { describe, expect, it } from "vitest";

import { taskNameFromText, textSaysMore } from "./task-name";

/** The same texts with the names they get, to hold against what is wanted. */
const named = (cases: Record<string, string>) =>
  Object.fromEntries(Object.keys(cases).map((text) => [text, taskNameFromText(text)]));

describe("a short name for a task made from a text (D332)", () => {
  it("leaves out the greeting, who writes and the way of asking", () => {
    const wanted = {
      "Hi, our furnace stopped blowing warm air. Can you come look this week? We're at 22 Elm St. Rita Moreau":
        "Furnace stopped blowing warm air",
      "Hi Sam, this is Rita Moreau from 22 Elm St, our sink is backed up": "Sink is backed up",
      "I need a quote for painting my deck": "Quote for painting my deck",
      "Bonjour, notre fournaise ne chauffe plus. Pouvez-vous passer cette semaine?": "Fournaise ne chauffe plus",
      "Allo! J'ai besoin d'un électricien pour changer mon panneau": "Électricien pour changer mon panneau",
    };
    expect(named(wanted)).toEqual(wanted);
  });

  it("never turns what they say around", () => {
    const wanted = {
      "We have no hot water!!": "No hot water",
      "There's no heat upstairs": "No heat upstairs",
      "On a plus d'eau chaude": "Plus d'eau chaude",
      "My husband will be home at 3": "My husband will be home at 3",
      "Do you do gutters?": "Do you do gutters?",
    };
    expect(named(wanted)).toEqual(wanted);
  });

  it("takes the sentence about the work, wherever it stands", () => {
    const wanted = {
      "Are you available this week? Need two outlets moved in the garage": "Need two outlets moved in the garage",
      "This is urgent! Water is pouring from the ceiling": "Water is pouring from the ceiling",
      "How are you? The deck boards are rotten": "The deck boards are rotten",
      "Hi. I got your number from Jake Thompson. We need our gutters cleaned before the snow.": "Gutters cleaned before the snow",
    };
    expect(named(wanted)).toEqual(wanted);
  });

  it("keeps what there is when a text says little", () => {
    const wanted = {
      Yes: "Yes",
      "Thank you": "Thank you",
      "Hello?": "Hello?",
      "👍": "👍",
      "": "",
      " \n ": "",
      "https://example.com/listing/4411": "https://example.com/listing/4411",
    };
    expect(named(wanted)).toEqual(wanted);
  });

  it("stops a long one at a comma, before the next thing or at a word", () => {
    const leak = "We have a leak under the kitchen sink and it's getting worse, the cabinet is soaked and the floor is starting to lift";
    expect(taskNameFromText(leak)).toBe("Leak under the kitchen sink and it's getting worse");
    const breaker = "The breaker for the kitchen trips every time we run the microwave and the toaster at the same time";
    expect(taskNameFromText(breaker)).toBe("The breaker for the kitchen trips every time we run the microwave");
    const taps = "The upstairs bathroom tap drips all night and the one in the kitchen has started too since last week";
    expect(taskNameFromText(taps)).toBe("The upstairs bathroom tap drips all night");
    const robinet = "Le robinet de la salle de bain coule toute la nuit et j'ai peur que le plancher soit mouillé en dessous";
    expect(taskNameFromText(robinet)).toBe("Le robinet de la salle de bain coule toute la nuit");
    const fans = "Replace the three ceiling fans upstairs plus the porch light beside the garage door before our party";
    expect(taskNameFromText(fans)).toBe("Replace the three ceiling fans upstairs plus the porch light beside the garage…");
    expect(taskNameFromText("a".repeat(400)).length).toBeLessThanOrEqual(80);
  });

  it("reads lines as sentences, unless one goes on in small letters", () => {
    const wanted = {
      "Fix the   leak\nunder the sink": "Fix the leak under the sink",
      "Fix the leak\n  \n\r\n under the sink": "Fix the leak under the sink",
      "Gate is stuck\nThanks\nMike": "Gate is stuck",
    };
    expect(named(wanted)).toEqual(wanted);
  });

  it("is there at once, whatever a customer types", () => {
    const started = performance.now();
    for (const mark of ["\n", " ", "!", ", ", ". ", "“", "\n ", "please ", "and ", "a\n"]) {
      const text = `${mark.repeat(20_000)}X`;
      textSaysMore(text, taskNameFromText(text));
    }
    expect(performance.now() - started).toBeLessThan(5000);
  });
});

describe("whether the text is worth showing under the name", () => {
  const saysMore = (text: string) => textSaysMore(text, taskNameFromText(text));

  it("isn't when only a greeting and the way of asking were left out", () => {
    const same = ["No hot water", "Hi, we have no hot water!", "Hi Sam, can you fix the sink please", "Hey! Our gate is stuck", "👍", ""];
    expect(same.filter(saysMore)).toEqual([]);
  });

  it("is when the text has a day, an address, who writes or anything else in it", () => {
    const more = [
      "Are you free Tuesday? Fix the sink",
      "No hot water. We're at 22 Elm St",
      "It's Rita, no hot water",
      "Rita here, no hot water",
      "No hot water\nPlease hurry",
    ];
    expect(more.filter((text) => !saysMore(text))).toEqual([]);
  });

  it("is when somebody gave the task another name", () => {
    expect(textSaysMore("Hi, we have no hot water", "Boiler at Rita's")).toBe(true);
    expect(textSaysMore("Hi, we have no hot water", "")).toBe(true);
    expect(textSaysMore("Hi, we have no hot water ", "Hi, we have no hot water")).toBe(false);
  });
});
