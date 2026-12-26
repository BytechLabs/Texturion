import { describe, expect, it } from "vitest";

import cases from "../vectors/conversation-lead.json";
import { conversationLead, linesOf } from "./conversation-lead";
import type { Lead, LeadFacts } from "./conversation-lead";

describe("what the line under a customer's name leads with", () => {
  it.each(cases as { name: string; facts: LeadFacts; lead: Lead | null }[])("$name", ({ facts, lead }) => {
    expect(conversationLead(facts)).toEqual(lead);
  });
});

describe(linesOf, () => {
  it("counts a long text and a photo for more than a short one", () => {
    expect(linesOf("Ok", false)).toBe(3);
    expect(linesOf("The kitchen faucet drips too, by the way. Could you look at that?", false)).toBe(5);
    expect(linesOf("", true)).toBe(10);
  });
});
