import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const VALID_URL = "https://abcdefghijkl.supabase.co";
const VALID_KEY = "sb_publishable_0123456789abcdef";
const VALID_API = "https://api.loonext.com";

// env.ts validates at module load, so each test stubs process.env first and
// then imports a fresh copy of the module.
async function importEnv() {
  return import("./env");
}

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("public env validation (SPEC §3, §10)", () => {
  it("exposes exactly the allowed NEXT_PUBLIC_* values when all are set", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", VALID_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", VALID_KEY);
    vi.stubEnv("NEXT_PUBLIC_API_URL", VALID_API);

    const { publicEnv } = await importEnv();
    expect(publicEnv).toEqual({
      NEXT_PUBLIC_SUPABASE_URL: VALID_URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: VALID_KEY,
      NEXT_PUBLIC_API_URL: VALID_API,
    });
  });

  describe("the host of the sample business", () => {
    const check = (sample: string, app: string | undefined = "https://app.loonext.com") => {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", VALID_URL);
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", VALID_KEY);
      vi.stubEnv("NEXT_PUBLIC_API_URL", VALID_API);
      vi.stubEnv("NEXT_PUBLIC_APP_ORIGIN", app);
      vi.stubEnv("NEXT_PUBLIC_BLOG_ORIGIN", "https://blog.loonext.com");
      vi.stubEnv("NEXT_PUBLIC_TRY_ORIGIN", sample);
      return importEnv();
    };

    it.each(["https://try.loonext.com", "http://localhost:3200"])("takes %s", async (sample) => {
      const { publicEnv } = await check(sample);
      expect(publicEnv.NEXT_PUBLIC_TRY_ORIGIN).toBe(sample);
    });

    it.each([
      ["the app's own", "https://app.loonext.com"],
      ["the app's own without https", "http://app.loonext.com"],
      ["the website's", "https://loonext.com"],
      ["the website's with www", "https://www.loonext.com"],
      ["the blog's", "https://blog.loonext.com"],
      ["one without https", "http://try.loonext.com"],
      ["one with a slash at the end", "https://try.loonext.com/"],
      ["one in capitals", "https://Try.loonext.com"],
    ])("refuses %s", async (_, sample) => {
      await expect(check(sample)).rejects.toThrow(/NEXT_PUBLIC_TRY_ORIGIN/);
    });

    it("refuses any while the app has no origin of its own", async () => {
      await expect(check("https://try.loonext.com", "")).rejects.toThrow(/NEXT_PUBLIC_TRY_ORIGIN/);
    });
  });

  it("fails loudly and names the key when the Supabase URL is missing", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", undefined);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", VALID_KEY);
    vi.stubEnv("NEXT_PUBLIC_API_URL", VALID_API);

    await expect(importEnv()).rejects.toThrow(
      /NEXT_PUBLIC_SUPABASE_URL/,
    );
  });

  it("fails loudly when the publishable key is empty", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", VALID_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_API_URL", VALID_API);

    await expect(importEnv()).rejects.toThrow(
      /NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY/,
    );
  });

  it("rejects a Supabase URL that is not a URL", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "not-a-url");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", VALID_KEY);
    vi.stubEnv("NEXT_PUBLIC_API_URL", VALID_API);

    await expect(importEnv()).rejects.toThrow(
      /NEXT_PUBLIC_SUPABASE_URL/,
    );
  });

  it("fails loudly when the API origin is missing", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", VALID_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", VALID_KEY);
    vi.stubEnv("NEXT_PUBLIC_API_URL", undefined);

    await expect(importEnv()).rejects.toThrow(/NEXT_PUBLIC_API_URL/);
  });

  // The Turnstile site key is optional: local dev and CI run without it, and
  // the auth screens only render the captcha when it is present.
  it("exposes the Turnstile site key when configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", VALID_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", VALID_KEY);
    vi.stubEnv("NEXT_PUBLIC_API_URL", VALID_API);
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "0x4AAAAAAAFakeKey");

    const { publicEnv } = await importEnv();
    expect(publicEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY).toBe("0x4AAAAAAAFakeKey");
  });

  it("treats a missing Turnstile site key as not configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", VALID_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", VALID_KEY);
    vi.stubEnv("NEXT_PUBLIC_API_URL", VALID_API);
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", undefined);

    const { publicEnv } = await importEnv();
    expect(publicEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY).toBeUndefined();
  });

  it("treats a blank Turnstile site key as not configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", VALID_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", VALID_KEY);
    vi.stubEnv("NEXT_PUBLIC_API_URL", VALID_API);
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");

    const { publicEnv } = await importEnv();
    expect(publicEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY).toBeUndefined();
  });

  // The PostHog key is optional: unset means analytics and error tracking are
  // silently off (lib/analytics/posthog.ts); dev/CI/previews need neither.
  it("exposes the PostHog key and the deployment when configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", VALID_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", VALID_KEY);
    vi.stubEnv("NEXT_PUBLIC_API_URL", VALID_API);
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_0123456789abcdef");
    vi.stubEnv("NEXT_PUBLIC_DEPLOY_ENV", "production");

    const { publicEnv } = await importEnv();
    expect(publicEnv.NEXT_PUBLIC_POSTHOG_KEY).toBe("phc_0123456789abcdef");
    expect(publicEnv.NEXT_PUBLIC_DEPLOY_ENV).toBe("production");
  });

  it("rejects a deployment name it does not know", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", VALID_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", VALID_KEY);
    vi.stubEnv("NEXT_PUBLIC_API_URL", VALID_API);
    vi.stubEnv("NEXT_PUBLIC_DEPLOY_ENV", "staging");

    await expect(importEnv()).rejects.toThrow(/NEXT_PUBLIC_DEPLOY_ENV/);
  });

  it("treats blank PostHog and deployment values as not configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", VALID_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", VALID_KEY);
    vi.stubEnv("NEXT_PUBLIC_API_URL", VALID_API);
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_DEPLOY_ENV", "");

    const { publicEnv } = await importEnv();
    expect(publicEnv.NEXT_PUBLIC_POSTHOG_KEY).toBeUndefined();
    expect(publicEnv.NEXT_PUBLIC_DEPLOY_ENV).toBeUndefined();
  });
});
