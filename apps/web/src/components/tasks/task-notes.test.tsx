// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { TaskLog } from "./task-log";
import { TaskNotes } from "./task-notes";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn<(path: string) => Promise<unknown>>() }));
vi.mock("@/lib/api/client", () => ({ apiFetch: (path: string) => apiFetch(path) }));
vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "c-1",
  useActiveCompany: () => ({ companyId: "c-1", role: "owner" }),
}));

const dana = { user_id: "u-1", display_name: "Dana Frost" };
const comment = (id: string, body: string, created_at: string) =>
  ({ kind: "comment", id, body, author: dana, edited_at: null, attachments: [], created_at });
const renamed = { kind: "event", id: "e1", event: "title", from: "Fix", to: "Fix tap", actor: dana, created_at: "2026-11-10T09:00:00Z" };

const show = (ui: React.ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>,
  );
const notes = <TaskNotes taskId="t1" userId="u-1" canModerate postedId={null} taskFileIds={[]} />;

beforeEach(() => {
  apiFetch.mockReset();
});
afterEach(cleanup);

it("lists what the crew wrote, and none of what changed", async () => {
  apiFetch.mockResolvedValue({
    data: [renamed, comment("c1", "Bring the ladder", "2026-11-10T10:00:00Z"), comment("c2", "Done, she's happy", "2026-11-10T15:00:00Z")],
    next_cursor: null,
  });
  show(notes);
  await expect(screen.findByRole("heading", { name: "Notes" })).resolves.toBeInstanceOf(Element);
  const rows = screen.getAllByRole("listitem").map((row) => row.textContent);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toContain("Bring the ladder");
  expect(rows[1]).toContain("Done, she's happy");
});

it("folds the older notes once there are six", async () => {
  apiFetch.mockResolvedValue({
    data: [1, 2, 3, 4, 5, 6].map((n) => comment(`c${n}`, `Note ${n}`, `2026-11-10T1${n}:00:00Z`)),
    next_cursor: null,
  });
  show(notes);
  await expect(screen.findByText("Note 6")).resolves.toBeInstanceOf(Element);
  expect(screen.queryByText("Note 2")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show earlier" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(6);
  expect(screen.queryByRole("button", { name: "Show earlier" })).toBeNull();
});

it("says nothing until somebody writes a note", async () => {
  apiFetch.mockResolvedValue({ data: [renamed], next_cursor: null });
  const { container } = show(notes);
  await waitFor(() => expect(apiFetch).toHaveBeenCalledOnce());
  await new Promise((resolve) => { setTimeout(resolve, 0); });
  expect(container.textContent).toBe("");
});

it("offers to try again when the notes don't load", async () => {
  apiFetch.mockRejectedValueOnce(new Error("offline"));
  show(notes);
  apiFetch.mockResolvedValue({ data: [comment("c1", "Bring the ladder", "2026-11-10T10:00:00Z")], next_cursor: null });
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await expect(screen.findByText("Bring the ladder")).resolves.toBeInstanceOf(Element);
});

it("keeps what changed behind one closed row", async () => {
  apiFetch.mockImplementation((path) => Promise.resolve(path.includes("record-activity")
    ? { data: [{ id: "a1", kind: "created", category: "change", occurred_at: "2026-11-10T09:00:00Z", actor: { type: "member", ...dana }, payload: {}, source: null }], next_cursor: null }
    : { data: [] }));
  show(<TaskLog taskId="t1" />);
  const row = screen.getByRole("button", { name: "What happened" });
  expect(row.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByText("Created")).toBeNull();
  fireEvent.click(row);
  await expect(screen.findByText("Created")).resolves.toBeInstanceOf(Element);
});

it("says that a note brought a video, which stands among the task's photos (D343)", async () => {
  const video = { id: "v1", file_name: "VID_1.mp4", content_type: "video/mp4", size_bytes: 9 };
  apiFetch.mockResolvedValue({
    data: [{ ...comment("c1", "It clicks", "2026-11-10T10:00:00Z"), attachments: [video] }],
    next_cursor: null,
  });
  show(<TaskNotes taskId="t1" userId="u-1" canModerate postedId={null} taskFileIds={["v1"]} />);
  await expect(screen.findByText("Added a video")).resolves.toBeInstanceOf(Element);
  expect(screen.queryByText("VID_1.mp4")).toBeNull();
});
