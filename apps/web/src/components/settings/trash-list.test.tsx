/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/error";
import type { TrashRow } from "@/lib/api/trash";
import { TrashList } from "./trash-list";

afterEach(cleanup);

const purgeMutate = vi.fn();
const restoreMutate = vi.fn();
const tellCustomer = vi.hoisted(() => vi.fn());
const state = { rows: [] as TrashRow[], photo: undefined as string | undefined, askedFor: [] as string[] };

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
  useTrashedPhoto: (id: string) => {
    state.askedFor.push(id);
    return { data: state.photo && { url: state.photo }, isError: !state.photo };
  },
}));
vi.mock("@/lib/api/team", () => ({
  useMembers: () => ({
    data: { data: [{ user_id: "u-2", display_name: "Priya Natarajan" }] },
  }),
}));
vi.mock("@/lib/api/companies", () => ({ useCompany: () => ({ data: { timezone: "America/New_York" } }) }));
vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ companyId: "co-1", userId: "u-1", role: "owner" }),
}));
vi.mock("@/components/tasks/task-correction-toast", () => ({ showBookingCorrection: tellCustomer }));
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
  state.photo = undefined;
  state.askedFor = [];
});

/** Presses the row that says `words`, and answers with the dialog it opened. */
function openRow(words: string | RegExp) {
  fireEvent.click(screen.getByRole("button", { name: words }));
  return within(screen.getByRole("dialog"));
}

describe(TrashList, () => {
  it("shows each thing as one row with no button on it but the row itself", () => {
    render(<TrashList />);
    const row = screen.getByRole("button", { name: /Dana Rivera/ });
    expect(row.textContent).toBe("ConversationDana Rivera4 messages30 days left");
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("puts the warning sign on a thing erased within a day, and on no other", () => {
    state.rows = [
      CONVERSATION,
      { ...CONVERSATION, id: "c-2", purge_after: new Date(Date.now() + 3_600_000).toISOString() },
    ];
    const { container } = render(<TrashList />);
    const signs = container.querySelectorAll("[data-slot=badge]");
    expect([...signs].map((sign) => sign.textContent)).toEqual(["Erased within a day"]);
    expect(signs[0].querySelector("svg")).not.toBeNull();
    expect(screen.getAllByText("30 days left")).toHaveLength(1);
    expect(openRow(/Erased within a day/).getByText("Erased within a day")).toBeInstanceOf(Element);
  });

  it("opens what it was and who deleted it, with Restore as the one main action", () => {
    render(<TrashList />);
    const dialog = openRow(/Dana Rivera/);
    expect(dialog.getByRole("heading", { name: "Conversation" })).toBeInstanceOf(Element);
    expect(dialog.getByText("4 messages")).toBeInstanceOf(Element);
    expect(dialog.getByText(/by Priya Natarajan/)).toBeInstanceOf(Element);
    const filled = dialog.getAllByRole("button").filter((button) => button.dataset.variant === "default");
    expect(filled.map((button) => button.textContent)).toEqual(["Restore"]);
  });

  it("quotes a deleted text in its row, and shows its own words when opened", () => {
    state.rows = [{
      ...CONVERSATION,
      kind: "message",
      message: { contact_name: "Dana Rivera", contact_phone: null, conversation_id: "c-1", direction: "inbound", snippet: "Thursday" },
    }];
    render(<TrashList />);
    const dialog = openRow(/“Thursday”/);
    expect(dialog.getByText("Thursday")).toBeInstanceOf(Element);
  });

  it("offers to copy the number of somebody with no name", () => {
    state.rows = [{
      ...CONVERSATION,
      conversation: { contact_name: null, contact_phone: "+12125550123", message_count: 4 },
    }];
    render(<TrashList />);
    const dialog = openRow(/555-0123/);
    expect(dialog.getByRole("button", { name: /Copy.*555-0123/ })).toBeInstanceOf(Element);
  });

  it("restores the row's kind and id, then closes", () => {
    restoreMutate.mockImplementation((_targets, options) => options.onSuccess({ scheduledMissed: 0, corrections: [] }));
    render(<TrashList />);
    fireEvent.click(openRow(/Dana Rivera/).getByRole("button", { name: "Restore" }));
    expect(restoreMutate.mock.calls[0][0]).toEqual([
      { kind: "conversation", id: "c-1" },
    ]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("tells the crew how many scheduled texts missed their send time", () => {
    restoreMutate.mockImplementation((_targets, options) => options.onSuccess({ scheduledMissed: 2, corrections: [] }));
    render(<TrashList />);
    fireEvent.click(openRow(/Dana Rivera/).getByRole("button", { name: "Restore" }));
    expect(toast.success).toHaveBeenCalledWith("Restored. 2 scheduled texts missed their send times.");
  });

  it("stays open with the server's own sentence when a restore is refused", () => {
    restoreMutate.mockImplementation((_targets, options) =>
      options.onError(new ApiError("conflict", "Restore the conversation first.", 409)),
    );
    render(<TrashList />);
    const dialog = openRow(/Dana Rivera/);
    fireEvent.click(dialog.getByRole("button", { name: "Restore" }));
    expect(dialog.getByRole("alert").textContent).toBe("Restore the conversation first.");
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
          linked_tasks: [
            { id: "job-1", number: 123, title: "Fix upstairs tap", trashed: true },
            { id: "job-2", number: 124, title: "Order a new tap", trashed: false },
            // As a server from before titles were sent has it.
            { id: "job-3", number: 125, trashed: true },
          ],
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
    expect(screen.getAllByRole("button")).toHaveLength(2);
    const dialog = openRow(/Went to voicemail/);
    expect(dialog.getByRole("heading", { name: "Call" })).toBeInstanceOf(Element);
    expect(dialog.getAllByText(/task/).map((line) => line.textContent)).toEqual([
      "Includes the task “Fix upstairs tap”",
      "Linked to the task “Order a new tap”",
      "Includes task #125",
    ]);
  });

  it("makes Delete forever wait for the typed word, and purges only then", () => {
    render(<TrashList />);
    fireEvent.click(openRow(/Dana Rivera/).getByRole("button", { name: "Delete forever" }));

    // One dialog: this one took the place of the first.
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByRole("heading", { name: "Delete this forever?" })).toBeInstanceOf(Element);
    expect(dialog.getByText("This conversation with Dana Rivera can't be brought back.")).toBeInstanceOf(
      Element,
    );
    expect(dialog.queryByRole("button", { name: "Restore" })).toBeNull();
    const confirm = dialog.getByRole<HTMLButtonElement>("button", { name: "Delete forever" });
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

  describe("a deleted task", () => {
    const task = (later: number, times: { scheduled_at?: string; due_on?: string } = {}): TrashRow => ({
      kind: "task",
      id: "t-1",
      deleted_at: new Date().toISOString(),
      deleted_by_user_id: "u-2",
      purge_after: inDays(29),
      task: {
        contact_name: "Kevin Tran",
        contact_phone: "+12125550123",
        number: 12,
        title: "Fix upstairs tap",
        later,
        scheduled_at: null,
        due_on: null,
        due_at: null,
        ...times,
      },
    });

    it("goes by its own name, with the customer under it", () => {
      state.rows = [task(0)];
      render(<TrashList />);
      expect(screen.getByRole("button").textContent).toBe("TaskFix upstairs tapKevin Tran30 days left");
      expect(openRow(/Fix upstairs tap/).queryByText(/after it/)).toBeNull();
    });

    it.each([
      [1, "Includes the one after it"],
      [3, "Includes the 3 after it"],
    ])("says that %i later ones come back with it", (later, words) => {
      state.rows = [task(later)];
      render(<TrashList />);
      expect(openRow(/Fix upstairs tap/).getByText(words)).toBeInstanceOf(Element);
    });

    it.each([
      [{ scheduled_at: "2020-03-07T15:00:00Z" }, /^Was booked Mar 7, 2020, 10 AM/],
      [{ due_on: "2020-03-07" }, /^Was due Mar 7, 2020$/],
      [{ scheduled_at: "2099-03-07T15:00:00Z" }, /^Booked Mar 7, 2099, 10 AM/],
      [{ due_on: "2099-03-07" }, /^Due Mar 7, 2099$/],
    ])("says when %o was, so two of one name can be told apart", (times, words) => {
      state.rows = [task(0, times)];
      render(<TrashList />);
      expect(openRow(/Fix upstairs tap/).getByText(words)).toBeInstanceOf(Element);
    });

    it("says what the customer is told once it is back", () => {
      const correction = { id: "s-1", contact_name: "Kevin Tran" };
      restoreMutate.mockImplementation((_targets, options) =>
        options.onSuccess({ scheduledMissed: 0, corrections: [correction] }));
      state.rows = [task(0)];
      render(<TrashList />);
      fireEvent.click(openRow(/Fix upstairs tap/).getByRole("button", { name: "Restore" }));
      expect(restoreMutate.mock.calls[0][0]).toEqual([{ kind: "task", id: "t-1" }]);
      expect(tellCustomer).toHaveBeenCalledWith(correction);
    });
  });

  describe("a deleted file", () => {
    const file = (file_name: string, content_type: string): TrashRow => ({
      kind: "file",
      id: "f-1",
      deleted_at: new Date().toISOString(),
      deleted_by_user_id: "u-2",
      purge_after: inDays(29),
      file: {
        contact_name: "Kevin Tran",
        contact_phone: "+12125550123",
        file_name,
        content_type,
        size_bytes: 2048,
      },
    });

    it("is the customer's photo, never a file name, and is shown once opened", () => {
      state.rows = [file("IMG_2231.jpg", "image/jpeg")];
      state.photo = "https://files.test/preview";
      render(<TrashList />);
      expect(screen.getByRole("button").textContent).toBe("PhotoKevin TranPhoto30 days left");
      expect(state.askedFor).toEqual([]);

      const dialog = openRow(/Kevin Tran/);
      expect(dialog.getByRole("heading", { name: "Photo" })).toBeInstanceOf(Element);
      expect(dialog.queryByText(/IMG_2231/)).toBeNull();
      const photo = dialog.getByRole<HTMLImageElement>("img", { name: "Photo" });
      expect(photo.src).toBe("https://files.test/preview");
      expect(new Set(state.askedFor)).toEqual(new Set(["f-1"]));
      // A format the browser can't draw leaves nothing in its place.
      fireEvent.error(photo);
      expect(dialog.queryByRole("img")).toBeNull();
    });

    it("still opens where the server doesn't give the photo", () => {
      state.rows = [file("IMG_2231.jpg", "image/jpeg")];
      render(<TrashList />);
      const dialog = openRow(/Kevin Tran/);
      expect(dialog.queryByRole("img")).toBeNull();
      fireEvent.click(dialog.getByRole("button", { name: "Restore" }));
      expect(restoreMutate.mock.calls[0][0]).toEqual([{ kind: "file", id: "f-1" }]);
    });

    it("goes by its name under the customer when it is not a photo", () => {
      state.rows = [file("quote.pdf", "application/pdf")];
      render(<TrashList />);
      expect(screen.getByRole("button").textContent).toBe("FileKevin Tranquote.pdf30 days left");
      openRow(/quote\.pdf/);
      expect(state.askedFor).toEqual([]);
    });
  });
});
