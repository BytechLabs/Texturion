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

  it("waits 10 minutes, on the clock somebody set for the customer", async () => {
    vi.setSystemTime("2027-01-05T17:00:00Z");
    customer({ contact_phone_e164: "+14165550182", contacts: { timezone: "America/Vancouver" } });
    await expect(visitTexts(getDb(env), "company", [HALL])).resolves.toEqual([{
      task_id: "hall", send_at: "2027-01-05T17:10:00.000Z", clock_timezone: "America/Vancouver", clock_source: "contact",
    }]);
  });

  it("says at once that somebody runs late, though never at night", async () => {
    vi.setSystemTime("2027-01-05T17:00:00Z");
    customer({ contact_phone_e164: "+14165550182", contacts: null });
    await expect(visitTexts(getDb(env), "company", [HALL], true)).resolves.toMatchObject([{ send_at: "2027-01-05T17:02:00.000Z", late: true }]);
    vi.setSystemTime("2027-01-06T03:00:00Z");
    await expect(visitTexts(getDb(env), "company", [HALL], true)).resolves.toMatchObject([{ send_at: "2027-01-06T13:00:00.000Z" }]);
  });

  it("waits for the morning where the customer is", async () => {
    vi.setSystemTime("2027-01-06T03:00:00Z");
    customer({ contact_phone_e164: "+14165550182", contacts: null });
    await expect(visitTexts(getDb(env), "company", [HALL])).resolves.toMatchObject([
      { send_at: "2027-01-06T13:00:00.000Z", clock_timezone: "America/Toronto" },
    ]);
  });

  it("skips a task with no customer", async () => {
    await expect(visitTexts(getDb(env), "company", [{ id: "order", conversation_id: null }])).resolves.toEqual([]);
  });
});
