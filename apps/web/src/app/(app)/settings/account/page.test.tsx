/** @vitest-environment happy-dom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { canSeeSettingsSection } from "@loonext/shared";
import type { MemberRole } from "@loonext/shared";

import AccountSettingsPage from "./page";
import { LocaleProvider } from "@/i18n/provider";
import { useMe } from "@/lib/api/me";
import { chooseOption } from "@/test/simple-select-driver";

interface Request {
  method?: string;
  body?: unknown;
}

const { state, apiFetch, getUser, updateUser, endSession, push } = vi.hoisted(() => ({
  state: { role: "member" },
  apiFetch: vi.fn<(path: string, request?: Request) => Promise<unknown>>(),
  getUser: vi.fn(),
  updateUser: vi.fn(),
  endSession: vi.fn(),
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push }) }));
vi.mock("@/lib/supabase/browser", () => ({
  getSupabaseBrowser: () => ({ auth: { getUser, updateUser } }),
}));
vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("@/lib/auth/end-session", () => ({ endSessionOnThisDevice: endSession }));
vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "c-1",
  useActiveCompany: () => ({
    companyId: "c-1",
    role: state.role,
    displayName: "Sam Reed",
    membership: { name: "Reed Roofing" },
  }),
}));
vi.mock("@/components/settings/calendar-section", () => ({ CalendarSection: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

let locale: string | null;
let ownedNames: string[];

/** What the server answers: `/v1/me` remembers a saved language. */
function answer(path: string, request?: Request) {
  if (path === "/v1/me" && request?.method === "PATCH") {
    ({ locale } = { locale, ...(request.body as { locale?: string | null }) });
    return {};
  }
  if (path === "/v1/me") {
    return {
      has_password: true,
      linked_accounts: [],
      locale,
      memberships: [
        ...ownedNames.map((name) => ({ company_id: name, name, role: "owner" })),
        { company_id: "c-1", name: "Reed Roofing", role: "member" },
      ],
    };
  }
  if (path === "/v1/mfa") {
    return { factors: [], enrolled: false, recovery_codes_remaining: 0, aal: "aal1" };
  }
  if (path === "/v1/account/deletion-preview") {
    return { open_conversations: 0, open_tasks: 0 };
  }
  return {};
}

function AppLanguage({ children }: { children: ReactNode }) {
  return (
    <LocaleProvider userLocale={useMe().data?.locale} deviceLocale="en" companyLocale="en">
      {children}
    </LocaleProvider>
  );
}

function open(role: MemberRole = "member") {
  state.role = role;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AppLanguage>
        <AccountSettingsPage />
      </AppLanguage>
    </QueryClientProvider>,
  );
}

const button = (name: string) => screen.queryByRole("button", { name });
const dialog = () => within(screen.getByRole("dialog"));
const appears = (find: () => unknown) => waitFor(() => expect(find()).not.toBeNull());

beforeEach(() => {
  locale = null;
  ownedNames = [];
  apiFetch.mockReset().mockImplementation(async (path, request) => answer(path, request));
  getUser.mockReset().mockResolvedValue({ data: { user: { email: "sam@example.test" } }, error: null });
  updateUser.mockReset().mockResolvedValue({ error: null });
  endSession.mockReset().mockResolvedValue(undefined);
  push.mockReset();
});
afterEach(cleanup);

describe("your profile", () => {
  it("offers to save your name only once it's changed", async () => {
    open();
    const name = screen.getByLabelText("Name");
    expect(button("Save")).toBeNull();
    fireEvent.change(name, { target: { value: "Sam Reid" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith("/v1/me", {
        method: "PATCH",
        body: { display_name: "Sam Reid" },
      }),
    );
  });

  it("changes the language of the page at once, and can follow the browser again", async () => {
    open();
    const language = () => document.querySelector<HTMLElement>("#your-language-select")!;
    await waitFor(() => expect(language().hasAttribute("disabled")).toBe(false));
    chooseOption(language(), "fr-CA");
    await appears(() => screen.queryByRole("heading", { name: "Compte" }));

    await waitFor(() => expect(language().hasAttribute("disabled")).toBe(false));
    chooseOption(language(), "browser");
    await appears(() => screen.queryByRole("heading", { name: "Account" }));
    expect(apiFetch).toHaveBeenCalledWith("/v1/me", { method: "PATCH", body: { locale: null } });
  });

  it("goes back to the old language when it couldn't be saved", async () => {
    open();
    const language = document.querySelector<HTMLElement>("#your-language-select")!;
    await waitFor(() => expect(language.hasAttribute("disabled")).toBe(false));
    apiFetch.mockImplementation(async (path, request) => {
      if (request?.method === "PATCH") throw new Error("offline");
      return answer(path, request);
    });
    chooseOption(language, "fr-CA");
    await waitFor(() => expect(language.dataset.value).toBe("browser"));
    expect(screen.queryByRole("heading", { name: "Compte" })).toBeNull();
  });
});

describe("keyboard shortcuts", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("can be turned off on a computer, and aren't mentioned on a phone", () => {
    const width = (matches: boolean) =>
      vi.stubGlobal("matchMedia", () => ({
        matches,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }));
    width(true);
    open();
    expect(screen.queryByRole("switch", { name: "Keyboard shortcuts" })).not.toBeNull();
    cleanup();
    width(false);
    open();
    expect(screen.queryByRole("switch", { name: "Keyboard shortcuts" })).toBeNull();
  });
});

describe("signing in", () => {
  it("shows the address, the password and the second step", async () => {
    open();
    await appears(() => screen.queryByText("sam@example.test"));
    expect(button("Password")).not.toBeNull();
    await appears(() => button("Two-factor authentication Off"));
  });

  it("changes the address in a form the row opens, and says to confirm from both", async () => {
    open();
    await appears(() => button("Email sam@example.test"));
    fireEvent.click(screen.getByRole("button", { name: "Email sam@example.test" }));
    fireEvent.change(dialog().getByLabelText("New email"), {
      target: { value: "sam.reed@example.test" },
    });
    fireEvent.click(dialog().getByRole("button", { name: "Change email" }));
    await waitFor(() =>
      expect(updateUser).toHaveBeenCalledWith({
        email: "sam.reed@example.test",
        data: { locale: "en" },
      }),
    );
    await appears(() => screen.queryByText(/We've emailed both your old and new address/));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("doesn't open a form for an address Apple made", async () => {
    getUser.mockResolvedValue({
      data: { user: { email: "x7@privaterelay.appleid.com" } },
      error: null,
    });
    open();
    await appears(() => screen.queryByText("x7@privaterelay.appleid.com"));
    expect(screen.queryByRole("button", { name: /^Email/ })).toBeNull();
  });

  it("can be tried again without reloading the page", async () => {
    getUser.mockResolvedValueOnce({ data: { user: null }, error: new Error("offline") });
    open();
    await appears(() => button("Try again"));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText("sam@example.test")).not.toBeNull());
  });
});

describe("signing out", () => {
  it("ends the session on this browser and goes to the login page", async () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/login"));
    expect(endSession).toHaveBeenCalledWith("c-1");
  });
});

describe("leaving a workspace", () => {
  it("is on a page a member can open, and asks before it happens", () => {
    expect(canSeeSettingsSection("account", "member")).toBe(true);
    open();
    fireEvent.click(screen.getByRole("button", { name: "Leave workspace" }));
    expect(screen.getByRole("dialog").textContent).toContain("Leave Reed Roofing?");
    expect(apiFetch).not.toHaveBeenCalledWith(expect.stringContaining("leave"), expect.anything());
  });

  it("is not offered to the owner", () => {
    open("owner");
    expect(button("Leave workspace")).toBeNull();
  });
});

describe("deleting your account", () => {
  it("waits for the word to be typed, and doesn't mention work nobody has", async () => {
    open();
    await appears(() => button("Delete account"));
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    await waitFor(() => expect(dialog().queryByText(/go back to your team/)).toBeNull());

    const confirm = dialog().getByRole<HTMLButtonElement>("button", { name: "Delete account" });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(dialog().getByLabelText("Type delete to confirm"), {
      target: { value: " Delete " },
    });
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith("/v1/account", { method: "DELETE" }),
    );
  });

  it("asks for the word in the reader's language", async () => {
    locale = "fr-CA";
    open();
    await appears(() => button("Supprimer le compte"));
    fireEvent.click(screen.getByRole("button", { name: "Supprimer le compte" }));
    fireEvent.change(dialog().getByLabelText("Tapez supprimer pour confirmer"), {
      target: { value: "supprimer" },
    });
    expect(
      dialog().getByRole<HTMLButtonElement>("button", { name: "Supprimer le compte" }).disabled,
    ).toBe(false);
  });

  it("tells an owner what comes first, with the way there", async () => {
    ownedNames = ["Reed Roofing"];
    open("owner");
    await appears(() => button("Delete account"));
    expect(button("Change owner")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    expect(dialog().queryByText(/^You own Reed Roofing\. .* give it to a teammate/)).not.toBeNull();
    expect(dialog().queryByRole("button", { name: "Delete account" })).toBeNull();
    fireEvent.click(dialog().getByRole("button", { name: "Change owner" }));
    expect(push).toHaveBeenLastCalledWith("/settings/team#ownership");
    fireEvent.click(dialog().getByRole("button", { name: "Close workspace" }));
    expect(push).toHaveBeenLastCalledWith("/settings/workspace#close-workspace");
  });

  it("names what a member owns elsewhere, without the way to this one", async () => {
    ownedNames = ["Harbour Painting", "Reed Siding"];
    open("member");
    await appears(() => button("Delete account"));
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    expect(dialog().queryByText(/^You own Harbour Painting and Reed Siding\./)).not.toBeNull();
    expect(button("Change owner")).toBeNull();
  });
});
