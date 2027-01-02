import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getDb } from "../db";
import { supabaseStub } from "../test/routes-harness";
import { completeEnv, stubFetch } from "../test/support";
import { visitTexts } from "./visit-texts";

const env = completeEnv();
const HALL = { id: "hall", conversation_id: "thread" };

function customer(conversation: unknown) {
  const sb = supabaseStub(env);
  sb.on("GET", "/rest/v1/conversations", () => [conversation]);
  stubFetch(sb.route);
}

describe("telling a customer they're booked", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }));
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("reads on the clock somebody set for the customer", async () => {
    vi.setSystemTime("2027-01-05T17:00:00Z");
    customer({ contact_phone_e164: "+14165550182", contacts: { timezone: "America/Vancouver" }, companies: { timezone: "America/Toronto" } });
    await expect(visitTexts(getDb(env), "company", [HALL])).resolves.toEqual([{
      task_id: "hall", clock_timezone: "America/Vancouver", clock_source: "contact",
    }]);
  });

  it("reads on the business's clock, wherever the customer's number is from", async () => {
    customer({ contact_phone_e164: "+16045550182", contacts: { timezone: null }, companies: { timezone: "America/Toronto" } });
    await expect(visitTexts(getDb(env), "company", [HALL])).resolves.toEqual([{
      task_id: "hall", clock_timezone: "America/Toronto", clock_source: "company",
    }]);
  });

  it("marks the text of somebody who runs late", async () => {
    customer({ contact_phone_e164: "+14165550182", contacts: null, companies: { timezone: "America/Toronto" } });
    await expect(visitTexts(getDb(env), "company", [HALL], true)).resolves.toMatchObject([{ task_id: HALL.id, late: true }]);
  });

  it("skips a task with no customer", async () => {
    await expect(visitTexts(getDb(env), "company", [{ id: "order", conversation_id: null }])).resolves.toEqual([]);
  });
});
