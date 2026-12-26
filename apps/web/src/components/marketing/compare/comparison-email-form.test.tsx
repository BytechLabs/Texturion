/**
 * @vitest-environment happy-dom
 */
import { requireString } from "../../../lib/api/test-support";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stubTurnstile } from "@/test/turnstile";
import { compareUiEn } from "@/i18n/marketing/compare-ui";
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

describe("what stands on the page afterwards", () => {
  async function send(answer: () => Response) {
    vi.stubGlobal("fetch", vi.fn(async () => answer()));
    render(<ComparisonEmailForm><h2>We will email you this table</h2></ComparisonEmailForm>);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "dana@example.com" } });
    fireEvent.click(screen.getByRole("checkbox"));
    await act(async () => { fireEvent.click(screen.getByRole("button")); });
  }

  it.each([
    [true, "sent", compareUiEn.formSentHeading, compareUiEn.formSentBody],
    [false, "failed", compareUiEn.formNotSentHeading, compareUiEn.formNotSentBody],
  ])("leaves only the outcome when sent is %s", async (sent, kind, heading, body) => {
    await send(() => Response.json({ ok: true, sent }, { status: 201 }));
    const outcome = screen.getByRole("status");
    expect(outcome.dataset.outcome).toBe(kind);
    expect(document.body.textContent).toBe(heading + body);
    await waitFor(() => expect(document.activeElement).toBe(outcome));
  });

  it("keeps the offer, the address and the tick when the request fails", async () => {
    await send(() => Response.json({}, { status: 500 }));
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe(compareUiEn.formError);
    expect(alert.dataset.outcome).toBe("failed");
    expect(screen.getByRole("heading").textContent).toBe("We will email you this table");
    expect(screen.getByDisplayValue("dana@example.com").hasAttribute("aria-invalid")).toBe(false);
    expect(screen.getByRole("checkbox").getAttribute("aria-checked")).toBe("true");
  });

  it("says the email wasn't sent when the security check fails", async () => {
    env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "site-key";
    const turnstile = stubTurnstile();
    await send(() => Response.json({ ok: true, sent: true }));
    await act(async () => { turnstile.latest()["error-callback"](); });
    expect(screen.getByRole("alert").textContent).toBe(compareUiEn.formCheckFailed);
    expect(screen.getByDisplayValue("dana@example.com")).toBeInstanceOf(Element);
  });
});
