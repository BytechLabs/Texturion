/**
 * @vitest-environment happy-dom
 *
 * Who is offered the delete on a file: the person who added it, or somebody who may
 * delete records. The server refuses everybody else.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Attachment, TaskAttachmentItem } from "@/lib/api/types";

import { NoteFilesDialog } from "./note-files-dialog";
import { TaskAttachments } from "./task-attachments";

const state = { role: "member", files: [] as Attachment[] };

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "c-1",
  useActiveCompany: () => ({ companyId: "c-1", userId: "me", role: state.role }),
}));
vi.mock("@/lib/api/trash", () => ({ useRestoreFromTrash: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/lib/api/attachments", () => ({
  useDeleteAttachment: () => ({ isPending: false, mutate: vi.fn() }),
  useOwnerAttachments: () => ({ data: { data: state.files }, isPending: false, isError: false }),
  useUploadAttachment: () => ({ isPending: false, mutateAsync: vi.fn() }),
}));
vi.mock("./attachment-item", () => ({
  ReportFileDialog: () => null,
  AttachmentItem: ({ attachment, onRemove }: { attachment: { id: string }; onRemove?: () => void }) => (
    <span>{`${attachment.id} ${onRemove ? "can" : "cannot"} be deleted`}</span>
  ),
}));

const uploads = { mine: "me", theirs: "somebody-else", unknown: null };
const file = {
  file_name: "quote.pdf",
  content_type: "application/pdf",
  size_bytes: 2048,
  created_at: "2026-07-04T10:00:00Z",
};

afterEach(() => {
  cleanup();
  state.role = "member";
});

function expectDeletable(ids: string[]) {
  for (const id of Object.keys(uploads)) {
    const text = `${id} ${ids.includes(id) ? "can" : "cannot"} be deleted`;
    expect(screen.getByText(text), text).toBeInstanceOf(Element);
  }
}

describe.each([
  ["read_only", []],
  ["member", ["mine"]],
  ["admin", ["mine", "theirs", "unknown"]],
] as [string, string[]][])("a %s", (role, deletable) => {
  it("sees the delete on a note's files only when it would work", () => {
    state.role = role;
    state.files = Object.entries(uploads).map(([id, uploaded_by_user_id]) => ({
      ...file, id, owner_type: "note", owner_id: "n1", conversation_id: null, uploaded_by_user_id,
    }));
    render(<NoteFilesDialog noteId="n1" onClose={vi.fn()} />);
    expectDeletable(deletable);
  });

  it("sees the same on a task's files, and never on a customer's own photo", () => {
    state.role = role;
    const item = (id: string, uploaded_by_user_id: string | null): TaskAttachmentItem => ({
      ...file, id, source: "note", kind: "file", note_id: "n1", work_phase: null,
      added_by_user_id: "me", uploaded_by_user_id,
    });
    render(
      <TaskAttachments
        items={[
          ...Object.entries(uploads).map(([id, by]) => item(id, by)),
          { ...item("photo", null), source: "mms", note_id: null },
        ]}
      />,
    );
    expectDeletable(deletable);
    expect(screen.getByText("photo cannot be deleted")).toBeInstanceOf(Element);
  });
});
