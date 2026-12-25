import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getDb } from "../db";
import type { Env } from "../env";
import { opsNotice } from "../observability/capture";
import type * as Capture from "../observability/capture";
import { FakeRest, telnyxError, TelnyxMock } from "../telnyx/test-support";
import { completeEnv, stubFetch } from "../test/support";
import { endUnauthorizedLeg } from "./unauthorized-leg";
import type { UnauthorizedLeg } from "./unauthorized-leg";

vi.mock("../observability/capture", async (original) => ({
  ...(await original<typeof Capture>()),
  opsNotice: vi.fn(async () => {}),
}));

const COMPANY = "11111111-1111-4111-8111-111111111111";
const MEMBER = "22222222-2222-4222-8222-222222222222";
const HANGUP = /\/v2\/calls\/leg-1\/actions\/hangup$/;

function world() {
  const env: Env = { ...completeEnv(), TELNYX_WEBRTC_CONNECTION_ID: "softphones" };
  const rest = new FakeRest(env);
  rest.table("member_telephony_credentials");
  rest.table("audit_log");
  rest.insert("member_telephony_credentials", {
    company_id: COMPANY,
    user_id: MEMBER,
    telnyx_credential_id: "cred-1",
    sip_username: "gencredMember1",
  });
  const telnyx = new TelnyxMock();
  telnyx.on("DELETE", /\/v2\/telephony_credentials\/cred-1$/, () => ({ data: {} }));
  stubFetch(rest.route(), telnyx.route());
  const end = (leg: Partial<UnauthorizedLeg>) =>
    endUnauthorizedLeg(env, getDb(env), {
      call_control_id: "leg-1",
      connection_id: "softphones",
      to: "+14155550100",
      ...leg,
    });
  return { env, rest, telnyx, end };
}

beforeEach(() => {
  vi.mocked(opsNotice).mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a call the server never placed", () => {
  it.each([
    { from: "gencredMember1" },
    { from: "sip:gencredMember1@sip.telnyx.com" },
    { from: "+14155550199", from_sip_uri: "gencredMember1@sip.telnyx.com" },
  ])("is ended, recorded and costs the member their sign-in ($from)", async (leg) => {
    const w = world();
    w.telnyx.on("POST", HANGUP, () => ({ data: {} }));
    await w.end(leg);
    expect(w.telnyx.callsTo("POST", HANGUP)).toHaveLength(1);
    expect(w.rest.rows("audit_log")).toEqual([
      expect.objectContaining({
        company_id: COMPANY,
        actor_user_id: MEMBER,
        action: "call.unregistered_placed",
      }),
    ]);
    expect(w.rest.rows("member_telephony_credentials")).toHaveLength(0);
    expect(w.telnyx.callsTo("DELETE", /cred-1$/)).toHaveLength(1);
    expect(opsNotice).toHaveBeenCalledOnce();
  });

  it("blames nobody when the event does not name a sign-in", async () => {
    const w = world();
    w.telnyx.on("POST", HANGUP, () => ({ data: {} }));
    await w.end({ from: "+14155550199" });
    expect(opsNotice).toHaveBeenCalledOnce();
    expect(w.rest.rows("audit_log")).toHaveLength(0);
    expect(w.rest.rows("member_telephony_credentials")).toHaveLength(1);
  });

  it("only hangs up a leg the server dialed itself", async () => {
    const w = world();
    w.telnyx.on("POST", HANGUP, () => ({ data: {} }));
    await w.end({ from: "+14155550199", connection_id: w.env.TELNYX_VOICE_CONNECTION_ID });
    expect(w.telnyx.callsTo("POST", HANGUP)).toHaveLength(1);
    expect(opsNotice).not.toHaveBeenCalled();
  });

  it("tries the hangup again, and fails the event if it never lands", async () => {
    const w = world();
    w.telnyx.on("POST", HANGUP, () => telnyxError(503, "unavailable"));
    await expect(w.end({ from: "gencredMember1" })).rejects.toThrow("Telnyx 503");
    expect(w.telnyx.callsTo("POST", HANGUP)).toHaveLength(3);
    // The sign-in is gone either way.
    expect(w.rest.rows("member_telephony_credentials")).toHaveLength(0);
  });
});
