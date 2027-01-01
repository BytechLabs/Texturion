import { REGISTERED_APPS } from "@loonext/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { supabaseStub } from "../test/routes-harness";
import { completeEnv, stubFetch } from "../test/support";
import { APP_CONNECTIONS_PATH, sendSecondFactorNotices } from "./account-notices";
import { EMAIL_URL, sendKey, sentEmail } from "../test/email-support";

const CLAIM = "/rest/v1/rpc/claim_second_factor_notices";
const RELEASE = "/rest/v1/rpc/release_second_factor_notice";
const FACTOR_ID = "11111111-1111-4111-8111-111111111111";

afterEach(() => vi.unstubAllGlobals());

function setup(providerStatus: number, locale: string | null) {
  const env = completeEnv();
  const sb = supabaseStub(env);
  sb.on("POST", CLAIM, () => [
    {
      factor_id: FACTOR_ID,
      user_id: "22222222-2222-4222-8222-222222222222",
      email: "tech@example.test",
      locale,
    },
  ]);
  sb.on("POST", RELEASE, () => null);
  sb.on("POST", "/rest/v1/rpc/api_claim_email_send", () => null);
  sb.on("POST", "/rest/v1/rpc/api_finish_email_send", () => null);
  const email: Request[] = [];
  stubFetch((url, request) => {
    if (url.href !== EMAIL_URL) return undefined;
    email.push(request.clone());
    return Response.json({ MessageId: "notice" }, { status: providerStatus });
  }, sb.route);
  return { env, sb, email };
}

describe("telling somebody an authenticator was added to their account", () => {
  it.each([
    [null, "An authenticator app was added to your account"],
    ["fr-CA", "Une application d’authentification a été ajoutée à votre compte"],
  ])("writes to the account holder in their language: %s", async (locale, subject) => {
    const { env, sb, email } = setup(200, locale);
    await sendSecondFactorNotices(env);

    expect(email).toHaveLength(1);
    expect(sb.find("POST", "/rest/v1/rpc/api_claim_email_send").map((call) => call.body)).toEqual([
      { p_key: sendKey(`second-factor-added:${FACTOR_ID}`, "tech@example.test") },
    ]);
    await expect(sentEmail(email[0])).resolves.toMatchObject({ to: ["tech@example.test"], subject });
    expect(sb.find("POST", RELEASE)).toHaveLength(0);
  });

  it("tries again later when the email could not be sent", async () => {
    const { env, sb } = setup(422, null);
    await expect(sendSecondFactorNotices(env)).rejects.toThrow("Second factor notice errors: 1.");
    expect(sb.find("POST", RELEASE)[0].body).toEqual({ p_factor_id: FACTOR_ID });
  });
});

describe("where an email about a connected app leads", () => {
  it("is Settings only for as long as no app can be connected", () => {
    // The email tells somebody to disconnect an app. Until the page where that
    // is done exists it can only lead to Settings, and so no app is listed.
    expect(APP_CONNECTIONS_PATH === "/settings" ? REGISTERED_APPS : []).toEqual([]);
  });
});
