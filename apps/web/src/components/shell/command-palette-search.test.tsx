// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CommandPalette } from "./command-palette";

const { search } = vi.hoisted(() => ({
  search: { current: {} } as { current: { data?: unknown; isFetching: boolean; isError: boolean } },
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/tasks",
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/lib/api/search", () => ({ useSearch: () => search.current }));
vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ role: "owner" }),
}));
vi.mock("@/components/blocked/block-number", () => ({ useBlockedNumber: () => ({ blocked: undefined }) }));
vi.mock("@/components/settings/settings-link-guard", () => ({ useCanOpenSettings: () => () => true }));

const none = { conversations: [], contacts: [], tasks: [], attachments: [], templates: [], voicemails: [] };
const dana = {
  ...none,
  conversations: [
    { id: "c1", contact: { name: "Dana Reyes", phone_e164: "+14155550104" }, snippet: "Thanks", direction: "inbound" },
  ],
};
const found = (data: unknown) => { search.current = { data, isFetching: false, isError: false }; };
const rows = () => screen.queryAllByRole("option").map((row) => row.textContent);

async function type(words: string) {
  render(<CommandPalette />);
  act(() => { window.dispatchEvent(new Event("loonext:open-command")); });
  fireEvent.change(await screen.findByRole("combobox"), { target: { value: words } });
  await act(async () => { await vi.advanceTimersByTimeAsync(300); });
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("searching everything", () => {
  it("shows only what matches a customer's name, and no setting spelled a little like it", async () => {
    found(dana);
    await type("dana");
    expect(rows()).toEqual(["Dana ReyesThanks", "See all in Inbox"]);
  });

  it("selects the first result, so Enter opens it", async () => {
    found(dana);
    await type("dana");
    expect(screen.getAllByRole("option")[0]?.getAttribute("aria-selected")).toBe("true");
  });

  it("guesses at a misspelled setting when nothing else was found", async () => {
    found(none);
    await type("voicmail");
    expect(rows().join(" ")).toContain("Voicemail");
    expect(rows()).not.toContain("See all in Inbox");
  });

  it("finds a page and an action by name", async () => {
    found(none);
    await type("new ta");
    expect(rows()).toEqual(["New task"]);
  });

  it("puts what the words name before what mentions them", async () => {
    found(dana);
    await type("new");
    expect(rows().slice(0, 3)).toEqual(["New text", "New task", "Dana ReyesThanks"]);
  });

  it("says when nothing matches", async () => {
    found(none);
    await type("zzqx");
    expect(rows()).toEqual([]);
    expect(screen.getByRole("status").textContent).toBe("No matches.");
  });
});
