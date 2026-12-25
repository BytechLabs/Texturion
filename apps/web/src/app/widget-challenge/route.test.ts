import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "./route";

async function siteKey(answer: () => Promise<Response>): Promise<string | undefined> {
  const fetchMock = vi.fn(answer);
  vi.stubGlobal("fetch", fetchMock);
  const page = await GET(new Request("https://app.test/widget-challenge"));
  expect(fetchMock).toHaveBeenCalledWith("https://api.test/widget/challenge-key", expect.anything());
  return /data-sitekey="([^"]*)"/.exec(await page.text())?.[1];
}

describe("the website button's captcha page", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.test");
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "shared-key");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("uses the button's own key once it has one", async () => {
    await expect(siteKey(async () => Response.json({ site_key: "own-key" }))).resolves.toBe("own-key");
  });

  it("shares the sign-in key until then", async () => {
    await expect(siteKey(async () => Response.json({ site_key: null }))).resolves.toBe("shared-key");
    await expect(siteKey(async () => new Response(null, { status: 404 }))).resolves.toBe("shared-key");
  });

  it("shows no check when the API cannot say which key to use", async () => {
    await expect(siteKey(async () => new Response(null, { status: 503 }))).resolves.toBe("");
    await expect(siteKey(async () => { throw new TypeError("offline"); })).resolves.toBe("");
  });
});
