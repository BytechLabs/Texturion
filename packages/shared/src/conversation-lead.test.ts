import { describe, expect, it } from "vitest";

import cases from "../vectors/conversation-lead.json";
import { conversationLead } from "./conversation-lead";
import type { Lead, LeadFacts } from "./conversation-lead";

describe("what the line under a customer's name leads with", () => {
  it.each(cases as { name: string; facts: LeadFacts; lead: Lead | null }[])("$name", ({ facts, lead }) => {
    expect(conversationLead(facts)).toEqual(lead);
  });
});
