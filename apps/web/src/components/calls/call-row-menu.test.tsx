/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Call } from "@/lib/api/types";
import { CallRow } from "./call-row";

const state = { canDelete: true };

vi.mock("@/components/blocked/block-number", () => ({
  useBlockedNumber: () => ({ blocked: undefined, canManage: true, unblock: vi.fn(), unblocking: false }),
  BlockNumberDialog: () => null,
}));
vi.mock("@/lib/api/trash", () => ({
  useDeleteCall: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteVoicemail: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/hooks/use-records-delete", () => ({
  useCanDeleteRecords: () => state.canDelete,
  useDeletedToast: () => () => undefined,
}));
vi.mock("@/lib/softphone/provider", () => ({
  useSoftphone: () => null,
  MicPermissionError: class MicPermissionError extends Error {
    override name = "MicPermissionError";
  },
}));
vi.mock("@/components/calls/voicemail-player", () => ({
  screeningLabel: () => null,
  VoicemailPlayer: () => <span>player</span>,
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));



afterEach(() => {
  cleanup();
  state.canDelete = true;
});

const call = {
  id: "call-1",
  call_session_id: "sess-1",
  caller_e164: "+14165550133",
  caller_name: null,
  contact_id: "k-1",
  contact_name: "Maria Alvarez",
  conversation_id: "conv-1",
  direction: "inbound",
  outcome: "answered",
  screening_result: null,
  started_at: "2026-08-08T18:00:00.000Z",
  forward_seconds: 30,
  voicemail_seconds: null,
  voicemail_transcript: null,
  voicemail_intake: null,
} as unknown as Call;

function listed(): string[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="menu"] [data-action]')).map(
    (el) => el.dataset.action ?? "",
  );
}

describe("#712 the call row's menu", () => {
  it("right-click on the row lists everything the row doesn't draw", () => {
    const { container } = render(<CallRow call={call} />);
    expect(screen.queryByRole("button")).toBeNull();
    fireEvent.contextMenu(container.firstElementChild!);
    expect(listed()).toEqual([
      "call-back",
      "text",
      "contact",
      "task",
      "details",
      "block",
      "delete-call",
    ]);
  });

  it("an unsaved number offers Add contact in place of Contact", () => {
    const unsaved = { ...call, contact_id: null, outcome: "missed" } as Call;
    const { container } = render(<CallRow call={unsaved} />);
    fireEvent.contextMenu(container.firstElementChild!);
    const ids = listed();
    expect(ids).toContain("add-contact");
    expect(ids).not.toContain("contact");
    // A task needs an answered call.
    expect(ids).not.toContain("task");
  });

  it("a member who cannot delete still gets the ways to reach the caller", () => {
    state.canDelete = false;
    const { container } = render(<CallRow call={call} />);
    fireEvent.contextMenu(container.firstElementChild!);
    expect(listed()).toEqual([
      "call-back",
      "text",
      "contact",
      "task",
      "details",
      "block",
    ]);
  });

  it("a call with nobody to reach and nothing deletable still opens its details", () => {
    state.canDelete = false;
    const withheld = {
      ...call,
      caller_e164: null,
      contact_id: null,
      conversation_id: null,
    } as Call;
    const { container } = render(<CallRow call={withheld} />);
    fireEvent.contextMenu(container.firstElementChild!);
    expect(listed()).toEqual(["details"]);
  });
});

describe("D279 a voicemail nobody has heard", () => {
  const voicemail = {
    ...call, outcome: "voicemail", voicemail_seconds: 42, voicemail_transcript: "The sink leaks again.", voicemail_heard: false,
  } as Call;

  it("says so and plays in the row, and keeps its player while it turns heard", () => {
    const { rerender } = render(<CallRow call={voicemail} />);
    expect(screen.getByText("New voicemail")).not.toBeNull();
    expect(screen.getByText("Maria Alvarez").className).toContain("font-semibold");
    rerender(<CallRow call={{ ...voicemail, voicemail_heard: true }} />);
    expect(screen.queryByText("New voicemail")).toBeNull();
    expect(screen.getByText("player")).not.toBeNull();
  });

  it("is a plain row with its words once somebody has heard it or got back to them", () => {
    for (const settled of [{ voicemail_heard: true }, { returned: true }]) {
      render(<CallRow call={{ ...voicemail, ...settled }} />);
      expect(screen.getByText("The sink leaks again.")).not.toBeNull();
      expect(screen.queryByText("player")).toBeNull();
      cleanup();
    }
  });
});
