import { describe, expect, it } from "vitest";

import cases from "../vectors/on-the-way.json";
import { onTheWay } from "./on-the-way";

describe("who told the customer they are on their way", () => {
  it.each(cases)("$name", ({ texts, now, way }) => {
    expect(onTheWay(texts, now)).toEqual(way);
  });
});
