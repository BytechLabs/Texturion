import { afterEach, describe, expect, it, vi } from "vitest";

import { completeEnv, stubFetch } from "../test/support";
import { verifyTurnstile, widgetCaptchaKeys } from "./turnstile";

const SECRET = "0x4AAAAAAASecret0123456789";
const TEST_SECRET = "1x0000000000000000000000000000000AA";

afterEach(() => {
  vi.unstubAllGlobals();
});

function check(answer: Record<string, unknown>, secret = SECRET): Promise<boolean> {
  stubFetch(() => Response.json(answer));
  return verifyTurnstile({
    secret,
    token: "token",
    ip: "203.0.113.7",
    action: "contact",
    origins: ["https://loonext.com", undefined],
  });
}

describe(verifyTurnstile, () => {
  it("accepts a token made for this form on our page", async () => {
    await expect(
      check({ success: true, action: "contact", hostname: "loonext.com" }),
    ).resolves.toBe(true);
  });

  it.each([
    ["another form", { success: true, action: "widget", hostname: "loonext.com" }],
    ["no named form", { success: true, hostname: "loonext.com" }],
    ["another site", { success: true, action: "contact", hostname: "example.com" }],
    ["a failed check", { success: false, action: "contact", hostname: "loonext.com" }],
  ])("refuses %s", async (_label, answer) => {
    await expect(check(answer)).resolves.toBe(false);
  });

  it("asks only for success with Cloudflare's test secret", async () => {
    await expect(check({ success: true, hostname: "example.com" }, TEST_SECRET)).resolves.toBe(true);
    await expect(check({ success: false }, TEST_SECRET)).resolves.toBe(false);
  });
});

describe(widgetCaptchaKeys, () => {
  it("needs both halves of the pair", () => {
    const env = completeEnv();
    const siteKey = "0x4AAAwidget";
    expect(widgetCaptchaKeys(env)).toBeNull();
    expect(widgetCaptchaKeys({ ...env, TURNSTILE_WIDGET_SITE_KEY: siteKey })).toBeNull();
    expect(widgetCaptchaKeys({ ...env, TURNSTILE_WIDGET_SECRET_KEY: SECRET })).toBeNull();
    expect(
      widgetCaptchaKeys({
        ...env,
        TURNSTILE_WIDGET_SITE_KEY: siteKey,
        TURNSTILE_WIDGET_SECRET_KEY: SECRET,
      }),
    ).toEqual({ siteKey, secret: SECRET });
  });
});
