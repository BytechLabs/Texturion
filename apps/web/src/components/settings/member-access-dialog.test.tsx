// @vitest-environment happy-dom
import type { MemberRole } from "@loonext/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import type { Invite } from "@/lib/api/types";
import { chooseOption, selectedValue } from "@/test/simple-select-driver";

import { InviteNumbersDialog, MemberAccessDialog } from "./member-access-dialog";

const { apiFetch, say } = vi.hoisted(() => ({ apiFetch: vi.fn(), say: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("sonner", () => ({ toast: { error: say } }));
vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "c1" }));

const line = (id: string, label: string, level = "text") => ({
  phone_number_id: id, number_e164: "+14155550100", label, level, decided_by: "unruled", principal: null,
});

beforeEach(() => {
  apiFetch.mockReset();
  say.mockReset();
  apiFetch.mockImplementation((_path: string, { method = "GET" }: { method?: string }) =>
    Promise.resolve(method === "GET" ? { numbers: [line("n1", "Office"), line("n2", "Emergency", "none")] } : {}));
});
afterEach(cleanup);

function show(dialog: React.ReactNode) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LocaleProvider userLocale="en">{dialog}</LocaleProvider>
    </QueryClientProvider>,
  );
}
function showPerson(name: string, role: MemberRole) {
  show(<MemberAccessDialog userId="u2" name={name} role={role} open onOpenChange={vi.fn()} />);
}
const office = () => screen.findByRole("combobox", { name: /^Office/ });
const changes = () => apiFetch.mock.calls.filter(([, options]) => options.method);

describe("the numbers somebody can use", () => {
  it("changes one where it is shown", async () => {
    showPerson("Sam", "member");
    chooseOption(await office(), "note");
    await waitFor(() => expect(changes()).toEqual([
      ["/v1/numbers/n1/access/people/u2", { method: "PUT", companyId: "c1", body: { level: "note" } }],
    ]));
    expect(selectedValue(await office())).toBe("note");
  });

  it("puts it back when it doesn't go through", async () => {
    showPerson("Sam", "member");
    await office();
    apiFetch.mockRejectedValueOnce(new ApiError("conflict", "Sam is an admin now.", 409));
    chooseOption(await office(), "none");
    await waitFor(() => expect(say).toHaveBeenCalledWith("Sam is an admin now."));
    expect(selectedValue(await office())).toBe("text");
  });

  it("asks for nothing when they have every number anyway", () => {
    showPerson("Dana", "admin");
    expect(screen.getByText("Admins reach every number").isConnected).toBe(true);
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("gives somebody who can only read two choices", async () => {
    showPerson("Jo", "read_only");
    expect((await office()).textContent).toBe("Can read");
  });

  it("can be tried again when it doesn't load", async () => {
    apiFetch.mockRejectedValueOnce(new Error("offline"));
    showPerson("Sam", "member");
    const again = await screen.findByRole("button", { name: "Try again" });
    again.click();
    expect((await office()).isConnected).toBe(true);
  });

  it("keeps what was chosen on an invite, on top of what the role starts with", async () => {
    const invite = { id: "i1", role: "member", numbers: { n2: "note" } } as unknown as Invite;
    show(<InviteNumbersDialog invite={invite} name="Sam" open onOpenChange={vi.fn()} />);
    chooseOption(await office(), "none");
    expect(selectedValue(screen.getByRole("combobox", { name: /^Emergency/ }))).toBe("note");
    await waitFor(() => expect(changes()).toEqual([
      ["/v1/invites/i1", { method: "PATCH", companyId: "c1", body: { numbers: { n1: "none", n2: "note" } } }],
    ]));
  });
});
