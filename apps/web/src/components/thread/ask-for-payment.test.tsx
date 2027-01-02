/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { formatMoney, paymentRequestSms } from "@loonext/shared";

import { makeTranslate } from "@/i18n/translate";

import { AskForPayment as Form } from "./ask-for-payment";

const fixture = vi.hoisted(() => ({
  companyLocale: "en",
  readiness: "ready",
  create: vi.fn(async () => undefined),
  record: vi.fn((_payment: unknown, { onSuccess }: { onSuccess: () => void }) => onSuccess()),
}));

vi.mock("@/i18n/provider", () => ({
  useLocale: () => ({ locale: "en" }),
  useT: () => makeTranslate("en"),
}));

vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ role: "owner" }),
}));

vi.mock("@/lib/api/companies", () => ({
  useCompany: () => ({ data: { name: "Example Plumbing", locale: fixture.companyLocale } }),
}));

vi.mock("@/lib/api/payments", () => ({
  usePayoutAccount: () => ({ data: { readiness: fixture.readiness, currency: "cad" } }),
  useMoneyCurrency: () => "cad",
  useCreatePaymentRequest: () => ({ mutateAsync: fixture.create, isPending: false }),
  useRecordPayment: () => ({ mutate: fixture.record, isPending: false }),
}));

beforeEach(() => {
  fixture.companyLocale = "en";
  fixture.readiness = "ready";
  fixture.create.mockClear();
  fixture.record.mockClear();
});
afterEach(cleanup);

function AskForPayment({ startsOpen = true, ...props }: Partial<ComponentProps<typeof Form>> & { startsOpen?: boolean }) {
  const [open, setOpen] = useState(startsOpen);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open</button>
      <Form conversationId="conversation-1" {...props} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

it("previews and sends the French recipient's default with an English seller interface", async () => {
  render(<AskForPayment contactLocale="fr-CA" />);
  expect(screen.getByLabelText("What for")).toHaveProperty("value", "Acompte");

  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "12.34" } });
  const preview = screen.getByText("They will receive:").nextElementSibling;
  expect(preview?.textContent).toBe(paymentRequestSms({
    businessName: "Example Plumbing",
    amountCents: 1234,
    currency: "cad",
    description: "Acompte",
    locale: "fr-CA",
    url: "https://app.loonext.com/pay/…",
  }));

  const askLabel = makeTranslate("en")("payments.askFor", {
    amount: formatMoney(1234, "cad", "cad", "en"),
  });
  fireEvent.click(screen.getByRole("button", { name: askLabel }));
  await waitFor(() => expect(fixture.create).toHaveBeenCalledExactlyOnceWith({
    amountCents: 1234,
    description: "Acompte",
    idempotencyKey: expect.any(String),
  }));
  await waitFor(() => expect(screen.queryByLabelText("What for")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  expect(screen.getByLabelText("What for")).toHaveProperty("value", "Acompte");
});

it.each([
  ["fr-CA", "inherit", "Acompte"],
  ["fr-CA", "en", "Deposit"],
  ["en", undefined, "Deposit"],
] as const)("resolves workspace %s and contact %s to %s", (workspaceLocale, contactLocale, description) => {
  fixture.companyLocale = workspaceLocale;
  render(<AskForPayment contactLocale={contactLocale} />);
  expect(screen.getByLabelText("What for")).toHaveProperty("value", description);
});

it("keeps the quote and operator description when the customer's language updates", () => {
  const agreed = { quoteId: "quote-1", amountCents: 1234, description: "First visit" };
  const { rerender } = render(<AskForPayment contactLocale="fr-CA" agreed={agreed} />);
  expect(screen.getByLabelText("What for")).toHaveProperty("value", "First visit");

  fireEvent.change(screen.getByLabelText("What for"), { target: { value: "Inspection" } });
  rerender(<AskForPayment contactLocale="en" agreed={agreed} />);
  expect(screen.getByLabelText("What for")).toHaveProperty("value", "Inspection");
});

function pick(button: string, item: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: button }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: item }));
}

it("shortens a long quote to what a payment can say, instead of having it refused", () => {
  render(<AskForPayment agreed={{ quoteId: "quote-1", amountCents: 9000, description: "x".repeat(400) }} />);
  expect(screen.getByLabelText("What for")).toHaveProperty("value", "x".repeat(200));
});

it("writes down cash instead of texting the customer", () => {
  render(<AskForPayment />);
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "450" } });
  pick("Already paid", "Cash");
  expect(fixture.record).toHaveBeenCalledExactlyOnceWith(
    { id: expect.any(String), conversationId: "conversation-1", amountCents: 45_000, description: "Deposit", paidBy: "cash" },
    expect.anything(),
  );
  expect(fixture.create).not.toHaveBeenCalled();
  expect(screen.queryByLabelText("Amount")).toBeNull();
});

it("lets a business without cards record what was paid and what is owed", () => {
  fixture.readiness = "not_connected";
  render(<AskForPayment />);
  expect(screen.getByRole("button", { name: "Mark paid" })).toHaveProperty("disabled", true);
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "80" } });
  expect(screen.queryByText("They will receive:")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Save as owed" }));
  expect(fixture.record).toHaveBeenCalledExactlyOnceWith(
    { id: expect.any(String), conversationId: "conversation-1", amountCents: 8000, description: "Work done", paidBy: null },
    expect.anything(),
  );
});

it("says which quote it asks for", async () => {
  render(<AskForPayment agreed={{ quoteId: "quote-1", amountCents: 45_000, description: "Water heater" }} />);
  fireEvent.click(screen.getByRole("button", { name: "Ask for $450" }));
  await waitFor(() => expect(fixture.create).toHaveBeenCalledExactlyOnceWith({
    amountCents: 45_000, description: "Water heater", quoteId: "quote-1", idempotencyKey: expect.any(String),
  }));
});

it.each([
  ["the work somebody chose, in other words", {}, "Blower motor and labour", "t1"],
  ["the work finished last", { isGuess: true }, "Replace the blower motor", "t1"],
  ["something else than the work finished last", { isGuess: true }, "Deposit for the new furnace", undefined],
])("D345: says which task it is for: %s", async (_, guess, description, taskId) => {
  render(<AskForPayment agreed={{ taskId: "t1", amountCents: null, description: "Replace the blower motor", ...guess }} />);
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "180" } });
  fireEvent.change(screen.getByLabelText("What for"), { target: { value: description } });
  fireEvent.click(screen.getByRole("button", { name: /^Ask for/ }));
  await waitFor(() => expect(fixture.create).toHaveBeenCalledOnce());
  expect(fixture.create).toHaveBeenCalledWith(expect.objectContaining({ amountCents: 18_000, description, taskId }));
});
