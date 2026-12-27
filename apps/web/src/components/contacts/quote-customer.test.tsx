/** @vitest-environment happy-dom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";

import { NewForCustomer } from "./quote-customer";

const { apiFetch, navigate, toastError, active } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  navigate: vi.fn(),
  toastError: vi.fn(),
  active: { role: "member", optedOut: false },
}));

vi.mock(import("@/lib/api/client"), async (importOriginal) => ({ ...await importOriginal(), apiFetch }));
vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "company-1", useActiveCompany: () => active }));
vi.mock("@/lib/use-navigate", () => ({ useNavigate: () => navigate }));
vi.mock("@/lib/api/companies", () => ({ useCompany: () => ({ data: { billing_currency: "cad" } }) }));
vi.mock("sonner", () => ({ toast: { error: toastError } }));

beforeEach(() => {
  apiFetch.mockImplementation(async (path: string) =>
    path.endsWith("/last-choice") ? { auto_remind: true } : { id: "q1", conversation_id: "c9" });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  active.role = "member";
  active.optedOut = false;
});

function show() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LocaleProvider userLocale="en">
        <NewForCustomer contactId="k1" customerName="Dana" optedOut={active.optedOut} task={{}} />
      </LocaleProvider>
    </QueryClientProvider>,
  );
}

const posted = () => apiFetch.mock.calls.filter(([, options]) => options.method === "POST");

function open() {
  show();
  fireEvent.keyDown(screen.getByRole("button", { name: "New" }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: "New quote" }));
}

function price() {
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "1250" } });
  fireEvent.change(screen.getByLabelText("The work"), { target: { value: "Porch steps" } });
}

it("texts the quote and opens the conversation it went into", async () => {
  open();
  fireEvent.click(screen.getByRole("button", { name: "Send quote" }));
  expect(screen.getByRole("alert").textContent).toBe("Put a number in, and make it more than zero.");
  price();
  await waitFor(() => expect(screen.getByRole("checkbox", { name: "Remind them after 3 and 7 days", checked: true })).toBeDefined());
  fireEvent.click(screen.getByRole("button", { name: /^Send for .*1,250/u }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith("/inbox/c9"));
  expect(posted().map(([path]) => path)).toEqual(["/v1/quotes", "/v1/quotes/q1/send"]);
  // The last quote reminded by itself, so this one does.
  expect(posted()[0][1].body).toMatchObject({ contact_id: "k1", amount_cents: 125_000, auto_remind: true });
});

it("saves a draft without texting", async () => {
  open();
  price();
  fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith("/inbox/c9"));
  expect(posted()).toHaveLength(1);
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

it("offers only a task to somebody who can't text, and for a customer who opted out", () => {
  active.role = "read_only";
  show();
  expect(screen.getByRole("button", { name: "New task" })).toBeDefined();
  expect(screen.queryByRole("button", { name: "New" })).toBeNull();
  cleanup();
  active.role = "member";
  active.optedOut = true;
  show();
  expect(screen.queryByRole("button", { name: "New" })).toBeNull();
});

it("D282: offers several prices once each has a name, and goes back to one", async () => {
  open();
  price();
  fireEvent.click(screen.getByRole("button", { name: "Add another price" }));
  expect(document.activeElement).toBe(screen.getByLabelText("Name of price 1"));
  fireEvent.change(screen.getByLabelText("Name of price 1"), { target: { value: "Cedar" } });
  fireEvent.change(screen.getByLabelText("Amount of price 2"), { target: { value: "900" } });
  fireEvent.click(screen.getByRole("button", { name: "Send for $900 to $1,250" }));
  expect(screen.getByRole("alert").textContent).toBe("Give each price a name. The customer picks between them.");

  fireEvent.click(screen.getByRole("button", { name: "Add another price" }));
  expect(screen.queryByRole("button", { name: "Add another price" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Remove price 3" }));
  fireEvent.change(screen.getByLabelText("Name of price 2"), { target: { value: " Pine " } });
  fireEvent.click(screen.getByRole("button", { name: "Send for $900 to $1,250" }));
  await waitFor(() => expect(navigate).toHaveBeenCalled());
  expect(posted()[0][1].body).toMatchObject({
    amount_cents: 90_000,
    options: [{ name: "Cedar", amount_cents: 125_000 }, { name: "Pine", amount_cents: 90_000 }],
  });
});
