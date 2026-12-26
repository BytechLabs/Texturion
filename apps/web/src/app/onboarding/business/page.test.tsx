/** @vitest-environment happy-dom */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import BusinessIdentityPage from "./page";

type AccountResponse = { data: { user: { email: string } } };

const { getUser, save, nav } = vi.hoisted(() => ({
  getUser: vi.fn<() => Promise<AccountResponse>>(),
  save: vi.fn(),
  nav: { search: "" },
}));

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  const listeners = new Set<() => void>();
  function push(href: string) {
    nav.search = href.split("?")[1] ?? "";
    for (const listener of listeners) listener();
  }
  return {
    useRouter: () => ({ push }),
    useSearchParams: () =>
      new URLSearchParams(
        useSyncExternalStore(
          (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
          () => nav.search,
        ),
      ),
  };
});
vi.mock("@/lib/supabase/browser", () => ({
  getAccessToken: vi.fn(),
  getSupabaseBrowser: () => ({ auth: { getUser } }),
}));
vi.mock("@/lib/api/onboarding", () => ({
  useSaveOnboardingRegistration: () => ({ isPending: false, mutateAsync: save }),
}));
vi.mock("@/lib/analytics/events", () => ({
  trackOnboardingStepViewed: vi.fn(),
  trackOnboardingStepCompleted: vi.fn(),
}));
vi.mock("../use-onboarding-state", () => {
  const company = { name: "Fixture Trades", country: "US" };
  const row = { street: "12 Dock Street", city: "Austin", state: "TX", postalCode: "78701" };
  const registration = { brand: { sole_proprietor: false, data: row }, campaign: null };
  return {
    useWizardStepGuard: () => ({
      ready: true,
      state: {
        status: "ready",
        companyId: "fixture-company",
        company,
        registration,
        snapshot: { company },
      },
    }),
  };
});

beforeEach(() => {
  vi.clearAllMocks();
  nav.search = "";
  save.mockResolvedValue({});
  getUser.mockResolvedValue({ data: { user: { email: "owner@example.com" } } });
});
afterEach(cleanup);

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function press(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

const heading = (name: string) => screen.findByRole("heading", { name });

/** What browser back does. */
async function goTo(search: string) {
  const { useRouter } = await import("next/navigation");
  act(() => useRouter().push(`/onboarding/business${search}`));
}

describe("the business details", () => {
  it("asks on three screens and saves them once, keeping what was typed on the way back", async () => {
    render(<BusinessIdentityPage />);
    expect(screen.queryByRole("link", { name: "Back" })).toBeNull();
    fill("Legal business name", "Harbour Electric LLC");
    fill("EIN", "12-3456789");
    press("Continue");
    await heading("Your business address");
    expect(screen.getByRole("link", { name: "Back" }).getAttribute("href")).toBe("/onboarding/business");
    await goTo("");
    expect(screen.getByLabelText<HTMLInputElement>("Legal business name").value).toBe("Harbour Electric LLC");
    press("Continue");
    await heading("Your business address");
    press("Continue");
    await heading("Your contact details");
    expect(save).not.toHaveBeenCalled();
    fill("Contact phone", "512 555 0182");
    press("Continue");
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.calls[0][0].brand).toMatchObject({
      companyName: "Harbour Electric LLC",
      ein: "12-3456789",
      street: "12 Dock Street",
      email: "owner@example.com",
      phone: "512 555 0182",
    });
  });

  it("asks a sole proprietor for one phone number, and sends it as both", async () => {
    render(<BusinessIdentityPage />);
    fireEvent.click(screen.getByRole("radio", { name: "No" }));
    fill("Legal first name", "Dana");
    fill("Legal last name", "Reyes");
    press("Continue");
    await heading("Your business address");
    press("Continue");
    await heading("Your contact details");
    expect(screen.queryByLabelText("Contact phone")).toBeNull();
    fill("Your mobile number", "(512) 555-0177");
    press("Continue");
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    const [[{ brand }]] = save.mock.calls;
    expect(brand).toMatchObject({ firstName: "Dana", phone: "+15125550177", mobilePhone: "+15125550177" });
    expect(brand).not.toHaveProperty("ein");
  });

  it("stays on a screen that isn't filled in", async () => {
    render(<BusinessIdentityPage />);
    press("Continue");
    await screen.findByText("Enter your legal business name.");
    expect(screen.queryByRole("heading", { name: "Your business address" })).toBeNull();
  });

  it("goes back to what is missing after a reload on the last screen", async () => {
    nav.search = "part=contact";
    render(<BusinessIdentityPage />);
    fill("Contact phone", "512 555 0182");
    press("Continue");
    await heading("Tell us about your business");
    expect(screen.getByText("Enter your legal business name.")).toBeInstanceOf(HTMLElement);
    expect(save).not.toHaveBeenCalled();
  });

  it("lets them do it later, since the inbox is open", () => {
    render(<BusinessIdentityPage />);
    expect(screen.getByRole("link", { name: "Later" }).getAttribute("href")).toBe("/inbox");
  });

  it.each([
    { emailEntered: "", expectedEmail: "owner@example.com" },
    { emailEntered: "work@example.com", expectedEmail: "work@example.com" },
  ])("preserves early edits and leaves $expectedEmail as the contact email", async ({ emailEntered, expectedEmail }) => {
    const account = Promise.withResolvers<AccountResponse>();
    getUser.mockReturnValueOnce(account.promise);
    nav.search = "part=contact";
    render(<BusinessIdentityPage />);

    const phone = screen.getByLabelText<HTMLInputElement>("Contact phone");
    const email = screen.getByLabelText<HTMLInputElement>("Contact email");
    fireEvent.change(phone, { target: { value: "512 555 0182" } });
    fireEvent.change(email, { target: { value: emailEntered } });

    await act(async () => account.resolve({ data: { user: { email: "owner@example.com" } } }));

    expect(phone.value).toBe("512 555 0182");
    expect(email.value).toBe(expectedEmail);
  });
});
