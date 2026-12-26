/**
 * @vitest-environment happy-dom
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { contactEn } from "@/i18n/marketing/contact";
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

function fillIn() {
  type(/name/i, "Dana Smith");
  type(/email/i, "dana@example.com");
  type(/business/i, "Smith Plumbing");
  type(/message|help/i, "Do you support teams of five?");
}

function expectEverythingKept() {
  for (const value of ["Dana Smith", "dana@example.com", "Smith Plumbing", "Do you support teams of five?"]) {
    expect(screen.getByDisplayValue(value)).toBeInstanceOf(Element);
  }
}

function expectSupportAddressOnce() {
  expect(document.body.textContent?.match(/support@loonext\.com/g)).toHaveLength(1);
}

describe(ContactForm, () => {
  it("says the message wasn't sent when the check fails, and keeps what was typed", async () => {
    const turnstile = stubTurnstile();
    const fetchMock = vi.fn(async () => Response.json({ ok: true }, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<ContactForm />);
    fillIn();
    await waitFor(() => expect(turnstile.render).toHaveBeenCalledOnce());

    fireEvent.click(screen.getByRole("button"));
    await act(async () => { turnstile.latest()["error-callback"](); });
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe(contactEn.checkFailed);
    expect(alert.dataset.outcome).toBe("failed");
    expect(document.activeElement).toBe(alert);
    expect(fetchMock).not.toHaveBeenCalled();
    expectEverythingKept();
    expectSupportAddressOnce();

    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(turnstile.render).toHaveBeenCalledTimes(2));
    await turnstile.pass("token-2");
    const sent = await screen.findByRole("status");
    expect(sent.textContent).toBe(contactEn.sentHeading + contactEn.sentBody);
    expect(sent.dataset.outcome).toBe("sent");
    expect(document.activeElement).toBe(sent);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps what was typed when the server refuses", async () => {
    const turnstile = stubTurnstile();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, { status: 500 })));
    render(<ContactForm />);
    fillIn();
    await waitFor(() => expect(turnstile.render).toHaveBeenCalledOnce());
    await turnstile.pass("token-1");
    fireEvent.click(screen.getByRole("button"));
    expect((await screen.findByRole("alert")).textContent).toBe(contactEn.serverError);
    expectEverythingKept();
    expectSupportAddressOnce();
  });

  it("names each missing field once, beside the field", () => {
    render(<ContactForm />);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByRole("alert").textContent).toBe(contactEn.formError);
    expect(screen.getAllByText(contactEn.nameRequired)).toHaveLength(1);
  });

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
