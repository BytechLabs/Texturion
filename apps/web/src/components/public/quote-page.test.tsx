// @vitest-environment happy-dom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { QuotePage } from "./quote-page";

vi.mock("@/env", () => ({
  publicEnv: { NEXT_PUBLIC_API_URL: "https://api.example.test" },
}));

describe(QuotePage, () => {
  it("shows the French withdrawal and removes the option to accept", () => {
    render(<QuotePage quote={{ locale: "fr-CA", withdrawn: true, status: "withdrawn" }} />);

    expect(screen.getByRole("heading", { name: "L’entreprise a retiré cette soumission" }).tagName).toBe("H1");
    expect(screen.getByRole("main").lang).toBe("fr-CA");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("sends the name from the French form and focuses the acceptance heading", async () => {
    const fetchQuote = vi.fn(() => Promise.resolve(new Response(null, { status: 200 })));
    vi.stubGlobal("fetch", fetchQuote);

    render(<QuotePage quote={{
      locale: "fr-CA",
      business_name: "Plomberie Martin",
      amount_cents: 45_000,
      currency: "cad",
      description: "Remplacer le chauffe-eau",
      status: "viewed",
      expires_on: "August 23",
      can_accept: true,
      accept_token: "test-accept-credential",
    }} />);

    const submit = screen.getByRole("button", { name: "Accepter cette soumission" });
    fireEvent.click(submit);
    expect(screen.getByRole("alert").textContent).toBe("Entrez votre nom pour accepter cette soumission.");
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Votre nom" }));
    expect(fetchQuote).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox", { name: "Votre nom" }), {
      target: { value: "  Camille Martin  " },
    });
    fireEvent.click(submit);

    const heading = await screen.findByRole("heading", { name: "Accepté. Plomberie Martin en a été informé." });
    expect(fetchQuote).toHaveBeenCalledExactlyOnceWith(
      "https://api.example.test/q/test-accept-credential/accept",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Camille Martin" }),
      },
    );
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it("D282: takes a yes only once they picked a price, and says which one", async () => {
    const fetchQuote = vi.fn(() => Promise.resolve(new Response(null, { status: 200 })));
    vi.stubGlobal("fetch", fetchQuote);
    render(<QuotePage quote={{
      business_name: "Apex Painting",
      amount_cents: 180_000,
      options: [{ name: "One coat", amount_cents: 180_000 }, { name: "Two coats", amount_cents: 240_000 }],
      currency: "cad",
      description: "Paint the hall",
      status: "viewed",
      expires_on: "August 23",
      can_accept: true,
      accept_token: "test-accept-credential",
    }} />);

    expect(screen.getAllByRole("radio").filter((radio) => radio.getAttribute("aria-checked") === "true")).toEqual([]);
    fireEvent.change(screen.getByRole("textbox", { name: "Your name" }), { target: { value: "Dana" } });
    fireEvent.click(screen.getByRole("button", { name: "Accept this quote" }));
    expect(screen.getByRole("alert").textContent).toBe("Choose a price");
    expect(document.activeElement).toBe(screen.getAllByRole("radio")[0]);
    expect(fetchQuote).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("radio", { name: /Two coats/u }));
    fireEvent.click(screen.getByRole("button", { name: "Accept $2,400" }));

    await screen.findByText("You accepted $2,400 for Paint the hall: Two coats");
    expect(fetchQuote).toHaveBeenCalledExactlyOnceWith(
      "https://api.example.test/q/test-accept-credential/accept",
      expect.objectContaining({ body: JSON.stringify({ name: "Dana", option: 1 }) }),
    );
  });

  it("opens again when the quote was answered in the meantime, so the receipt is what was kept", async () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { reload });
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json({ accepted: false, status: "accepted" }, { status: 409 }))));
    const { container } = render(<QuotePage quote={{
      business_name: "Apex Painting", amount_cents: 180_000, currency: "cad", description: "Paint the hall", status: "viewed",
      expires_on: "August 23", can_accept: true, accept_token: "test-accept-credential",
      options: [{ name: "One coat", amount_cents: 180_000 }, { name: "Two coats", amount_cents: 240_000 }],
    }} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Your name" }), { target: { value: "Dana" } });
    fireEvent.click(screen.getByRole("radio", { name: /Two coats/u }));
    fireEvent.click(screen.getByRole("button", { name: "Accept $2,400" }));
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(container.textContent).not.toContain("You accepted");
    vi.unstubAllGlobals();
  });

  it("uses the separate decline credential and focuses the result", async () => {
    const fetchQuote = vi.fn(() => Promise.resolve(new Response(null, { status: 200 })));
    vi.stubGlobal("fetch", fetchQuote);

    render(<QuotePage quote={{
      locale: "en",
      business_name: "Martin Plumbing",
      amount_cents: 45_000,
      currency: "cad",
      description: "Replace the water heater",
      status: "viewed",
      expires_on: "August 23",
      can_accept: true,
      accept_token: "test-accept-credential",
      decline_token: "test-decline-credential",
    }} />);
    fireEvent.click(screen.getByRole("button", { name: "Not right now" }));

    const heading = await screen.findByRole("heading", { name: "Quote declined" });
    expect(fetchQuote).toHaveBeenCalledExactlyOnceWith(
      "https://api.example.test/q/test-decline-credential/decline",
      { method: "POST" },
    );
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it("D358: says once that a new quote was opened, and nothing about one seen before", async () => {
    const fetchQuote = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
    vi.stubGlobal("fetch", fetchQuote);
    const quote = {
      business_name: "Apex Painting", amount_cents: 45_000, currency: "cad" as const, description: "Paint\nTwo coats",
      status: "sent", expires_on: "August 23", can_accept: true, accept_token: "a",
    };
    const view = render(<QuotePage quote={quote} token="view-token" />);
    await waitFor(() => expect(fetchQuote).toHaveBeenCalledExactlyOnceWith(
      "https://api.example.test/q/view-token/viewed", { method: "POST", keepalive: true },
    ));
    expect(screen.getByText("This price holds until August 23.")).toBeDefined();
    view.unmount();

    render(<QuotePage quote={{ ...quote, status: "viewed" }} token="view-token" />);
    expect(fetchQuote).toHaveBeenCalledOnce();
  });
});
