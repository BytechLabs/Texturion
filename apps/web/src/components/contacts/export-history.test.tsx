/**
 * @vitest-environment happy-dom
 *
 * #304 — asking for one customer's history from their record.
 *
 * Who is offered it is the contact menu's own list (record-actions.test.tsx).
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExportHistoryDialog } from "./export-history";
// #228: these sentences moved out of the component and into the catalogue.
// Read through it rather than re-typed here, so a reworded export note still
// has exactly one source and this test cannot drift from what ships.
import { contactsEn } from "@/i18n/sections/contacts";
import { ApiError } from "@/lib/api/error";

const { requestExport, toastSuccess, toastError } = vi.hoisted(() => ({
  requestExport: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@/lib/api/exports", () => ({
  useExportContactHistory: () => ({
    isPending: false,
    mutateAsync: requestExport,
  }),
}));
vi.mock("sonner", () => ({
  toast: { success: toastSuccess, error: toastError },
}));


const EXPORT_HISTORY_NOTE = contactsEn.exportHistoryNote;

beforeEach(() => {
  requestExport.mockReset();
  requestExport.mockResolvedValue({ export_id: "e1", already_building: false });
  toastSuccess.mockReset();
  toastError.mockReset();
});

afterEach(cleanup);

describe("#304 exporting one customer's history", () => {
  it("EH-1: says the dates are optional, and what happens after", () => {
    // Both are surprises otherwise, and being told afterwards that the owner
    // was emailed is the kind that makes somebody feel watched rather than
    // protected.
    render(<ExportHistoryDialog contactId="c1" open onOpenChange={vi.fn()} />);
    const note = screen.getByText(EXPORT_HISTORY_NOTE);
    expect(note.textContent).toContain("whole history");
    expect(note.textContent).toContain("owner is told");
  });

  it("EH-2: sends no range when the dates are empty", () => {
    // The API's contract: absent means everything. Sending an empty string
    // would be a date the server has to reject.
    render(<ExportHistoryDialog contactId="c1" open onOpenChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(requestExport).toHaveBeenCalledWith({ from: undefined, to: undefined });
  });

  it("EH-3: the last day of a range is INCLUDED", async () => {
    // Somebody who types "the 1st to the 31st" means the 31st. Sending the
    // start of the 31st would drop that whole day, and the export would come
    // back a day short with nothing to say it had.
    render(<ExportHistoryDialog contactId="c1" open onOpenChange={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("To"), {
      target: { value: "2026-07-31" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Export" }));

    await waitFor(() => expect(requestExport).toHaveBeenCalledOnce());
    const sent = requestExport.mock.calls[0][0] as { to: string };
    expect(new Date(sent.to).getHours()).toBe(23);
  });

  it("EH-4: says where to collect it, not merely that it worked", async () => {
    // It is asynchronous. "Done" with no destination is a person refreshing
    // this page waiting for something that will never appear on it.
    render(<ExportHistoryDialog contactId="c1" open onOpenChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Export" }));

    await waitFor(() => expect(toastSuccess).toHaveBeenCalledOnce());
    expect(toastSuccess.mock.calls[0][0]).toContain("Data export");
  });

  it("EH-5: shows the server's reason when it refuses", async () => {
    requestExport.mockRejectedValue(
      new ApiError("validation_failed", "The end of the period is before its start.", 422),
    );
    render(<ExportHistoryDialog contactId="c1" open onOpenChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Export" }));

    await waitFor(() => expect(toastError).toHaveBeenCalledOnce());
    expect(toastError.mock.calls[0][0]).toContain("before its start");
  });
});
