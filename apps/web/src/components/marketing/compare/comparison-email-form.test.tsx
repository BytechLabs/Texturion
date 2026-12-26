/**
 * @vitest-environment happy-dom
 */
import { requireString } from "../../../lib/api/test-support";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stubTurnstile } from "@/test/turnstile";
import { ComparisonEmailForm } from "./comparison-email-form";

const env = vi.hoisted((): { NEXT_PUBLIC_API_URL: string; NEXT_PUBLIC_TURNSTILE_SITE_KEY?: string } => ({
  NEXT_PUBLIC_API_URL: "https://api.test",
}));
vi.mock("@/public-env", () => ({ clientEnv: env }));
vi.mock("@/lib/analytics/events", () => ({
  trackComparisonRequested: vi.fn(),
}));


afterEach(() => {
  cleanup();
  delete env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
});

async function submit(locale: "en" | "fr-CA") {
  let submitted: Record<string, unknown> | null = null;
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, request?: RequestInit) => {
    submitted = JSON.parse(requireString(request?.body)) as Record<string, unknown>;
    return Response.json({ ok: true, sent: false });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<ComparisonEmailForm locale={locale} />);

  expect(
    screen.getByText(
      locale === "fr-CA"
        ? /Envoyez-moi cette comparaison/
        : /Email me this comparison/,
    ),
  ).toBeInstanceOf(Element);
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "dana@example.com" },
  });
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button"));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());

  expect(submitted).not.toBeNull();
  return submitted ?? {};
}

describe("comparison request locale", () => {
  it("submits fr-CA from the French comparison route", async () => {
    await expect(submit("fr-CA")).resolves.toMatchObject({
      email: "dana@example.com",
      source: "compare_page",
      locale: "fr-CA",
    });
  });

  it("keeps the English request explicit", async () => {
    await expect(submit("en")).resolves.toMatchObject({ locale: "en" });
  });

  it("sends the security check's token", async () => {
    env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "site-key";
    const turnstile = stubTurnstile();
    turnstile.render.mockImplementation((_container, options) => {
      expect(options.action).toBe("comparison");
      options.callback("token-1");
      return "widget";
    });
    await expect(submit("en")).resolves.toMatchObject({ turnstileToken: "token-1" });
  });
});
