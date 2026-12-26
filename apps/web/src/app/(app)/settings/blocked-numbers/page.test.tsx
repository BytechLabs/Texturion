/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BlockedNumbersPage from "./page";

// #725: the effect note reads company and query context these tests do not mount.
vi.mock("@/components/settings/call-effect-note", () => ({ CallEffectNote: () => null }));

afterEach(cleanup);

const unblockMutate = vi.fn();
const state = {
  rows: [] as {
    id: string;
    phone_e164: string;
    reason: string | null;
    blocked_by: string | null;
    created_at: string;
    contact_name?: string | null;
  }[],
};

vi.mock("@/lib/api/blocked-senders", () => ({
  useBlockedSenders: () => ({
    isPending: false,
    isError: false,
    data: { data: state.rows },
    refetch: vi.fn(),
  }),
  useUnblockSender: () => ({ mutate: unblockMutate, isPending: false }),
}));
vi.mock("@/components/inbox/member-avatar", () => ({
  useMemberNames: () => new Map([["u-1", "Priya Natarajan"]]),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));


beforeEach(() => {
  unblockMutate.mockReset();
  state.rows = [];
});

describe("/settings/blocked-numbers", () => {
  it("says so when nothing is blocked", () => {
    render(<BlockedNumbersPage />);
    expect(screen.getByText("No blocked numbers.")).toBeInstanceOf(Element);
  });

  it("lists the name and the number, and opens who blocked it, when and why", () => {
    state.rows = [
      {
        id: "b-1",
        phone_e164: "+14165550182",
        reason: "Keeps calling at night",
        blocked_by: "u-1",
        created_at: "2026-01-02T10:00:00Z",
        contact_name: "Dana Whitfield",
      },
    ];
    render(<BlockedNumbersPage />);
    expect(screen.getByText("Dana Whitfield")).toBeInstanceOf(Element);
    expect(screen.getByText("(416) 555-0182")).toBeInstanceOf(Element);
    expect(screen.queryByText(/Blocked by/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Dana Whitfield/ }));
    expect(screen.getByRole("dialog", { name: "Dana Whitfield" })).toBeInstanceOf(Element);
    expect(screen.getByText("Blocked by Priya Natarajan, Jan 2, 2026")).toBeInstanceOf(Element);
    expect(screen.getByText("Reason: Keeps calling at night")).toBeInstanceOf(Element);
  });

  it("unblocks the number that was opened", () => {
    state.rows = [
      {
        id: "b-7",
        phone_e164: "+14165550182",
        reason: null,
        blocked_by: null,
        created_at: "2026-01-02T10:00:00Z",
      },
    ];
    render(<BlockedNumbersPage />);
    expect(screen.queryByRole("button", { name: "Unblock" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "(416) 555-0182" }));
    fireEvent.click(screen.getByRole("button", { name: "Unblock" }));
    expect(unblockMutate.mock.calls[0][0]).toBe("b-7");
  });
});
