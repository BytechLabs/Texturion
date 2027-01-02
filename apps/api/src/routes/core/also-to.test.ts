import { afterEach, describe, expect, it, vi } from "vitest";

import { getDb } from "../../db";
import { restMatch, stubRoute } from "../../test/messaging-support";
import { completeEnv, stubFetch } from "../../test/support";
import { loadAlsoTo } from "./also-to";

const env = completeEnv();
const COMPANY = "cccccccc-0000-4000-8000-00000000000c";
const DANA = "aaaaaaaa-0000-4000-8000-00000000000a";
const LEE = "aaaaaaaa-0000-4000-8000-00000000000b";

afterEach(() => vi.unstubAllGlobals());

describe("who else got a text (D339)", () => {
  it("asks the database nothing when every text was for us alone", async () => {
    const any = stubRoute(() => true, () => []);
    stubFetch(any.route);
    const alsoTo = await loadAlsoTo(getDb(env), COMPANY, [{ id: "m1" }, { id: "m2", also_to: null }]);
    expect(alsoTo.size).toBe(0);
    expect(any.calls).toHaveLength(0);
  });

  it("names customers by any of their numbers, and leaves a stranger's number", async () => {
    const contacts = stubRoute(restMatch(env, "GET", "contacts"), (call) =>
      call.url.searchParams.has("phone_e164")
        ? [{ id: DANA, name: "Dana Sample", phone_e164: "+14155550101" }]
        : [{ id: LEE, name: null }]);
    const phones = stubRoute(restMatch(env, "GET", "contact_phones"), () => [
      { contact_id: LEE, phone_e164: "+14155550102" },
    ]);
    const ours = stubRoute(restMatch(env, "GET", "phone_numbers"), () => [{ number_e164: "+14155550109" }]);
    stubFetch(contacts.route, phones.route, ours.route);
    const message = { id: "m1", also_to: ["+14155550109", "+14155550101", "+14155550102", "+14155550103"] };
    const alsoTo = await loadAlsoTo(getDb(env), COMPANY, [message, { id: "m2", also_to: ["+14155550109"] }]);
    // Another of our own numbers is nobody else.
    expect(alsoTo.has("m2")).toBe(false);
    expect(alsoTo.get("m1")).toEqual([
      { phone_e164: "+14155550101", contact_id: DANA, name: "Dana Sample" },
      { phone_e164: "+14155550102", contact_id: LEE, name: null },
      { phone_e164: "+14155550103", contact_id: null, name: null },
    ]);
    for (const call of [...contacts.calls, ...phones.calls, ...ours.calls]) {
      expect(call.url.searchParams.get("company_id")).toBe(`eq.${COMPANY}`);
    }
    expect(contacts.calls.every((call) => call.url.searchParams.get("deleted_at") === "is.null")).toBe(true);
  });
});
