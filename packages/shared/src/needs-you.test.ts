import { describe, expect, it } from "vitest";

import cases from "../vectors/needs-you.json";
import { firstNeeds, needsInOrder } from "./needs-you";
import type { Need } from "./needs-you";

interface Case {
  name: string;
  needs: Need[];
  order: string[];
  first: string[];
}

const ids = (needs: readonly Need[]) => needs.map(({ id }) => id);

describe("what needs the member, as one list", () => {
  it.each(cases as Case[])("$name", ({ needs, order, first }) => {
    const all = needsInOrder(needs);
    expect(ids(all)).toEqual(order);
    expect(ids(firstNeeds(all))).toEqual(first);
  });
});
