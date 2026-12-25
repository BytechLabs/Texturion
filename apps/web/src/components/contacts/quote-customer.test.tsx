/** @vitest-environment happy-dom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";

import { QuoteCustomerButton } from "./quote-customer";

const { apiFetch, navigate, toastError, active } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  navigate: vi.fn(),
  toastError: vi.fn(),
  active: { role: "member" },
}));

vi.mock(import("@/lib/api/client"), async (importOriginal) => ({ ...await importOriginal(), apiFetch }));
vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "company-1", useActiveCompany: () => active }));
vi.mock("@/lib/use-navigate", () => ({ useNavigate: () => navigate }));
vi.mock("@/lib/api/companies", () => ({ useCompany: () => ({ data: { billing_currency: "cad" } }) }));
vi.mock("sonner", () => ({ toast: { error: toastError } }));

beforeEach(() => {
  apiFetch.mockResolvedValue({ id: "q1", conversation_id: "c9" });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  active.role = "member";
});

function open() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LocaleProvider userLocale="en">
        <QuoteCustomerButton contactId="k1" customerName="Dana" />
      </LocaleProvider>
    </QueryClientProvider>,
  );
  const button = screen.queryByRole("button", { name: "New quote" });
  if (button) fireEvent.click(button);
}

function price() {
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "1250" } });
  fireEvent.change(screen.getByLabelText("What the work is"), { target: { value: "Porch steps" } });
}

it("texts the quote and opens the conversation it went into", async () => {
  open();
  fireEvent.click(screen.getByRole("button", { name: "Send quote" }));
  expect(screen.getByRole("alert").textContent).toBe("Put a number in, and make it more than zero.");
  price();
  fireEvent.click(screen.getByRole("button", { name: /^Send for .*1,250/u }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith("/inbox/c9"));
  expect(apiFetch.mock.calls.map(([path]) => path)).toEqual(["/v1/quotes", "/v1/quotes/q1/send"]);
  expect(apiFetch.mock.calls[0][1].body).toMatchObject({ contact_id: "k1", amount_cents: 125_000 });
});

it("saves a draft without texting", async () => {
  open();
  price();
  fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith("/inbox/c9"));
  expect(apiFetch).toHaveBeenCalledOnce();
});

it("opens the conversation with the reason when the text could not go", async () => {
  apiFetch.mockImplementation(async (path: string) => {
    if (path.endsWith("/send")) throw new ApiError("conflict", "The quote text failed.", 409);
    return { id: "q1", conversation_id: "c9" };
  });
  open();
  price();
  fireEvent.click(screen.getByRole("button", { name: /^Send for/u }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith("/inbox/c9"));
  expect(toastError).toHaveBeenCalledWith("The quote text failed.");
});

it("is not offered to somebody who only reads", () => {
  active.role = "read_only";
  open();
  expect(screen.queryByRole("button", { name: "New quote" })).toBeNull();
});
