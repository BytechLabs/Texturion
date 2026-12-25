/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { requireString } from "@/lib/api/test-support";
import { stubTurnstile } from "@/test/turnstile";

import { ContactForm } from "./contact-form";

vi.mock("@/public-env", () => ({
  clientEnv: { NEXT_PUBLIC_API_URL: "https://api.test", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "site-key" },
}));
vi.mock("@/lib/analytics/events", () => ({ trackContactSubmitted: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function type(label: RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe(ContactForm, () => {
  it("runs the check while somebody writes, and sends its token", async () => {
    const turnstile = stubTurnstile();
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      Response.json({ ok: true }, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<ContactForm />);
    expect(turnstile.render).not.toHaveBeenCalled();

    type(/name/i, "Dana Smith");
    type(/email/i, "dana@example.com");
    type(/message|help/i, "Do you support teams of five?");
    await waitFor(() => expect(turnstile.render).toHaveBeenCalledOnce());
    expect(turnstile.latest()).toMatchObject({ sitekey: "site-key", action: "contact" });

    fireEvent.click(screen.getByRole("button"));
    expect(fetchMock).not.toHaveBeenCalled();
    await turnstile.pass("token-1");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(JSON.parse(requireString(fetchMock.mock.lastCall?.[1]?.body))).toMatchObject({
      email: "dana@example.com",
      turnstileToken: "token-1",
    });
  });
});
