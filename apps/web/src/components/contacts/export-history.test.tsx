/**
 * @vitest-environment happy-dom
 *
 * Who is offered it is the contact menu's own list (record-actions.test.tsx).
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/error";

import { ExportHistoryDialog } from "./export-history";

const { askForLink, viewer, toastError, openLink, onOpenChange } = vi.hoisted(() => ({
  askForLink: vi.fn(),
  viewer: { role: "owner" },
  toastError: vi.fn(),
  openLink: vi.fn(),
  onOpenChange: vi.fn(),
}));

vi.mock("@/lib/api/contacts", () => ({
  useCustomerDocument: () => ({ isPending: false, mutateAsync: askForLink }),
}));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => viewer }));
vi.mock("sonner", () => ({ toast: { error: toastError } }));

const DOCUMENT_URL = "https://api.example/customer-document/c1?signature=1";

function show() {
  render(<ExportHistoryDialog contactId="c1" open onOpenChange={onOpenChange} />);
}

function pressExport() {
  fireEvent.click(screen.getByRole("button", { name: "Export" }));
}

beforeEach(() => {
  vi.resetAllMocks();
  viewer.role = "owner";
  askForLink.mockResolvedValue({ url: DOCUMENT_URL });
  vi.spyOn(window.location, "assign").mockImplementation(openLink);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("exporting one customer's texts and calls", () => {
  it("saves all of them without asking for a date", async () => {
    show();
    expect(screen.queryByLabelText("From")).toBeNull();

    pressExport();

    await waitFor(() => expect(openLink).toHaveBeenCalledWith(DOCUMENT_URL));
    expect(askForLink).toHaveBeenCalledWith({});
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("starts from the last 30 days when dates are wanted", async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 24, 12), toFake: ["Date"] });
    show();
    fireEvent.click(screen.getByRole("radio", { name: "Choose dates" }));
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-12-01" } });

    pressExport();

    await waitFor(() => expect(askForLink).toHaveBeenCalledWith({ from: "2026-12-01", to: "2026-12-24" }));
  });

  it("cannot be pressed with half a period", () => {
    show();
    fireEvent.click(screen.getByRole("radio", { name: "Choose dates" }));
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "" } });
    expect(screen.getByRole("button", { name: "Export" }).hasAttribute("disabled")).toBe(true);
  });

  it("tells anybody but the owner that the owner hears about it", () => {
    show();
    expect(screen.queryByText(/The owner gets an email/)).toBeNull();
    cleanup();
    viewer.role = "admin";
    show();
    expect(screen.getByText(/The owner gets an email/).tagName).toBe("P");
  });

  it("stays open with the server's reason when it refuses", async () => {
    askForLink.mockRejectedValue(new ApiError("not_found", "No such contact.", 404));
    show();
    pressExport();
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("No such contact."));
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
