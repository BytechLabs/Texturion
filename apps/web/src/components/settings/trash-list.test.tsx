/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TrashRow } from "@/lib/api/trash";
import { TrashList } from "./trash-list";

afterEach(cleanup);

const purgeMutate = vi.fn();
const restoreMutate = vi.fn();
const state = { rows: [] as TrashRow[] };

vi.mock("@/lib/api/trash", () => ({
  useTrash: () => ({
    isPending: false,
    isError: false,
    hasNextPage: false,
    data: { pages: [{ data: state.rows, next_cursor: null }] },
    refetch: vi.fn(),
  }),
  usePurgeTrashItem: () => ({ mutate: purgeMutate, isPending: false }),
  useRestoreFromTrash: () => ({ mutate: restoreMutate, isPending: false }),
}));
vi.mock("@/lib/api/team", () => ({
  useMembers: () => ({
    data: { data: [{ user_id: "u-2", display_name: "Priya Natarajan" }] },
  }),
}));
vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ companyId: "co-1", userId: "u-1", role: "owner" }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));


const inDays = (days: number) =>
  new Date(Date.now() + days * 86_400_000 + 3_600_000).toISOString();

const CONVERSATION: TrashRow = {
  kind: "conversation",
  id: "c-1",
  deleted_at: new Date().toISOString(),
  deleted_by_user_id: "u-2",
  purge_after: inDays(29),
  conversation: {
    contact_name: "Dana Rivera",
    contact_phone: "+12125550123",
    message_count: 4,
  },
};

beforeEach(() => {
  purgeMutate.mockReset();
  restoreMutate.mockReset();
  state.rows = [CONVERSATION];
});

describe(TrashList, () => {
  it("says who, what, who deleted it, and how long is left", () => {
    render(<TrashList />);
    expect(screen.getByText("Dana Rivera")).toBeInstanceOf(Element);
    expect(screen.getByText("4 messages")).toBeInstanceOf(Element);
    expect(screen.getByText(/by Priya Natarajan/)).toBeInstanceOf(Element);
    expect(screen.getByText(/30 days left/)).toBeInstanceOf(Element);
  });

  it("restores the row's kind and id", () => {
    render(<TrashList />);
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(restoreMutate.mock.calls[0][0]).toEqual([
      { kind: "conversation", id: "c-1" },
    ]);
  });

  it("tells the crew how many scheduled texts missed their send time", () => {
    restoreMutate.mockImplementation((_targets, options) => options.onSuccess({ scheduledMissed: 2 }));
    render(<TrashList />);
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(toast.success).toHaveBeenCalledWith("Restored. 2 scheduled texts missed their send times.");
  });

  it("keeps a call and its voicemail apart even though they share an id", () => {
    state.rows = [
      {
        kind: "call",
        id: "x-1",
        deleted_at: new Date().toISOString(),
        deleted_by_user_id: null,
        purge_after: inDays(5),
        call: {
          contact_name: null,
          contact_phone: null,
          outcome: "voicemail",
          started_at: new Date().toISOString(),
          has_voicemail: true,
          linked_tasks: [{ id: "job-1", number: 123, trashed: true }],
        },
      },
      {
        kind: "voicemail",
        id: "x-1",
        deleted_at: new Date().toISOString(),
        deleted_by_user_id: null,
        purge_after: inDays(5),
        voicemail: {
          contact_name: null,
          contact_phone: null,
          started_at: new Date().toISOString(),
          voicemail_seconds: 12,
        },
      },
    ];
    render(<TrashList />);
    expect(screen.getAllByRole("button", { name: "Restore" })).toHaveLength(2);
    expect(screen.getByText("Includes task #123")).toBeDefined();
  });

  it("makes Delete forever wait for the typed word, and purges only then", () => {
    render(<TrashList />);
    fireEvent.click(screen.getByRole("button", { name: "Delete forever" }));

    expect(screen.getByText("Delete this forever?")).toBeInstanceOf(Element);
    expect(screen.getByText(/can't be undone/)).toBeInstanceOf(Element);
    const confirm = screen
      .getAllByRole("button", { name: "Delete forever" })
      .find((button) => button.closest("[role=dialog]")) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);

    const field = screen.getByLabelText("Type DELETE to confirm");
    fireEvent.change(field, { target: { value: "delet" } });
    expect(confirm.disabled).toBe(true);
    expect(purgeMutate).not.toHaveBeenCalled();

    fireEvent.change(field, { target: { value: "delete" } });
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    expect(purgeMutate.mock.calls[0][0]).toEqual({
      kind: "conversation",
      id: "c-1",
    });
  });

  it("restores a deleted file by its name", () => {
    state.rows = [{
      kind: "file",
      id: "f-1",
      deleted_at: new Date().toISOString(),
      deleted_by_user_id: "u-2",
      purge_after: inDays(29),
      file: {
        contact_name: null,
        contact_phone: "+12125550123",
        file_name: "quote.pdf",
        content_type: "application/pdf",
        size_bytes: 2048,
      },
    }];
    render(<TrashList />);
    expect(screen.getByText("quote.pdf")).toBeInstanceOf(Element);
    fireEvent.click(screen.getByRole("button", { name: /restore/i }));
    expect(restoreMutate.mock.calls[0][0]).toEqual([{ kind: "file", id: "f-1" }]);
  });
});
