import { describe, expect, it } from "vitest";

import cases from "../vectors/on-the-way.json";
import { onTheWay, RUNS_LATE } from "./on-the-way";
import { newestFunction } from "./state-machines/migration-text";

describe("who told the customer they are on their way", () => {
  it.each(cases)("$name", ({ texts, now, way }) => {
    expect(onTheWay(texts, now)).toEqual(way);
  });

  it("knows the words the database gives the text about a visit that runs late", () => {
    const words = newestFunction("late_visit_words");
    expect(RUNS_LATE.filter((said) => !words.includes(said))).toEqual([]);
  });
});
