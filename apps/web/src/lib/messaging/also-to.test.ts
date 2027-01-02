import { expect, it } from "vitest";

import type { Message } from "@/lib/api/types";

import { lastToSameOthers } from "./also-to";

const to = (id: string, direction: Message["direction"], ...numbers: string[]) => ({
  id, direction, also_to: numbers.length > 0 ? numbers.map((phone_e164) => ({ phone_e164, contact_id: null, name: null })) : null,
}) as Message;

it("names the others at the last text that went to them, and again when they change", () => {
  expect([...lastToSameOthers([
    to("alone", "inbound"),
    to("first", "inbound", "+1", "+2"),
    to("ours", "outbound"),
    to("same", "inbound", "+2", "+1"),
    to("fewer", "inbound", "+2"),
    to("private", "inbound"),
    to("again", "inbound", "+2"),
  ])]).toEqual(["again", "fewer", "same"]);
});
