// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/i18n/provider";
import type { TaskAttachmentItem } from "@/lib/api/types";
import { TaskAttachments } from "./task-attachments";

/** D224: what a photo is, and what can be done with it, is asked once it is open. */

vi.mock("@/lib/api/attachments", () => ({
  useDeleteAttachment: () => ({ isPending: false, mutate: vi.fn(), variables: undefined }),
  useAttachmentUrl: () => ({ data: { url: "https://x.test/a.jpg", variant: "original" }, isError: false, refetch: vi.fn() }),
  useReportAttachment: () => ({ isPending: false, isError: false, mutate: vi.fn() }),
}));
vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "c-1",
  useActiveCompany: () => ({ companyId: "c-1", userId: "u1", role: "member" }),
}));

const photo: TaskAttachmentItem = {
  id: "a",
  source: "note",
  kind: "image",
  file_name: "site.jpg",
  content_type: "image/jpeg",
  size_bytes: 1024,
  created_at: "2026-07-04T10:00:00Z",
  note_id: "n1",
  work_phase: "after",
  added_by_user_id: "u1",
  uploaded_by_user_id: "u1",
};

function openPhoto(over: Partial<TaskAttachmentItem> = {}) {
  const onLabel = vi.fn();
  const { container } = render(
    <LocaleProvider userLocale="en">
      <TaskAttachments names={new Map([["u1", "Priya"]])} items={[{ ...photo, ...over }]} onLabel={onLabel} />
    </LocaleProvider>,
  );
  const picture = container.querySelector("img");
  if (picture) fireEvent.load(picture);
  fireEvent.click(screen.getByRole("button"));
  return onLabel;
}

afterEach(cleanup);

describe("a photo of the work, opened", () => {
  it("says who took it, and changes its label", () => {
    const onLabel = openPhoto();
    expect(screen.getByRole("heading", { name: /^Priya, / }).isConnected).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Before" }));
    expect(onLabel).toHaveBeenLastCalledWith("n1", "before", "after");
    fireEvent.click(screen.getByRole("button", { name: "After" }));
    expect(onLabel).toHaveBeenLastCalledWith("n1", null, "after");
  });

  it("can be deleted, once somebody says so", () => {
    openPhoto();
    fireEvent.keyDown(screen.getByRole("button", { name: "More for this photo" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(screen.getByRole("dialog").isConnected).toBe(true);
  });

  it("shows a video between the photos, and plays it (D343)", () => {
    openPhoto({ kind: "file", file_name: "VID_20270101.mp4", content_type: "video/mp4", has_preview: true });
    expect(screen.getByRole("heading", { name: /^Priya, / }).isConnected).toBe(true);
    expect(document.querySelector("video")?.hasAttribute("autoplay")).toBe(true);
    expect(screen.queryByText("VID_20270101.mp4")).toBeNull();
  });

  it("offers no label and no delete for one the customer sent", () => {
    openPhoto({ source: "mms", note_id: null, work_phase: null });
    expect(screen.queryByRole("button", { name: "Before" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "More for this photo" }), { key: "Enter" });
    expect(screen.queryByRole("menuitem", { name: "Delete" })).toBeNull();
  });
});
