/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ContactDetail, GalleryItem } from "@/lib/api/types";

import { ContactFolds } from "./contact-folds";

const useAttachmentGallery = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/gallery", () => ({ useAttachmentGallery }));
vi.mock("@/components/thread/attachment-viewer", () => ({
  AttachmentViewer: ({ label }: { label: string }) => <p>viewing {label}</p>,
}));

const empty = {
  data: { pages: [{ data: [], next_cursor: null }], pageParams: [undefined] },
  isError: false,
  hasNextPage: false,
};
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("tab=files") }));
vi.mock("@/lib/api/calls", () => ({ useCalls: () => empty }));
vi.mock("@/lib/api/conversations", () => ({ useConversations: () => empty }));
vi.mock("@/components/calls/call-row", () => ({ CallRow: () => null }));
vi.mock("@/components/inbox/conversation-row", () => ({ ConversationRow: () => null }));
vi.mock("@/components/activity/activity-timeline", () => ({ ActivityTimeline: () => null }));

const contact = {
  id: "contact-1",
  name: "Dana Whitfield",
  phone_e164: "+14165550188",
} as ContactDetail;

function item(id: string, kind: "image" | "file"): GalleryItem {
  return {
    id,
    source: "task",
    kind,
    file_name: `${id}.${kind === "image" ? "jpg" : "pdf"}`,
    content_type: kind === "image" ? "image/jpeg" : "application/pdf",
    size_bytes: 2048,
    created_at: "2026-07-02T11:00:00Z",
    url: `https://files.example/${id}`,
    expires_at: "2026-07-02T12:00:00Z",
    ttl_seconds: 300,
  };
}

function show(items: GalleryItem[], hasNextPage = false, over = {}) {
  useAttachmentGallery.mockReturnValue({
    data: { pages: [{ data: items, next_cursor: null }], pageParams: [undefined] },
    isPending: false,
    isError: false,
    hasNextPage,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
    refetch: vi.fn(),
    ...over,
  });
  render(<ContactFolds contact={contact} />);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("a customer's files", () => {
  it("reads the customer's files, not one conversation's", () => {
    show([item("panel", "image")]);
    expect(useAttachmentGallery).toHaveBeenCalledWith({ contactId: "contact-1" });
  });

  it("opens a photo in the app", () => {
    show([item("panel", "image")]);
    fireEvent.load(screen.getByAltText("panel.jpg"));
    fireEvent.click(screen.getByRole("button", { name: /^Open photo from/ }));
    expect(screen.getByText("viewing panel.jpg").isConnected).toBe(true);
  });

  it("shows photos and files together, with no See all when that is everything", () => {
    show([item("panel", "image"), item("permit", "file")]);
    expect(screen.getByAltText("panel.jpg").isConnected).toBe(true);
    expect(screen.getByText("permit.pdf").isConnected).toBe(true);
    expect(screen.queryByRole("button", { name: "See all photos and files" })).toBeNull();
  });

  it("offers the rest when there are more than it shows", () => {
    show(Array.from({ length: 8 }, (_, n) => item(`photo-${n}`, "image")));
    expect(screen.getAllByRole("img")).toHaveLength(6);
    fireEvent.click(screen.getByRole("button", { name: "See all photos and files" }));
    expect(screen.getByRole("dialog", { name: "Photos and files" }).isConnected).toBe(true);
  });

  it("offers the rest when older pages are not loaded yet", () => {
    show([item("panel", "image")], true);
    expect(screen.getByRole("button", { name: "See all photos and files" }).isConnected).toBe(true);
  });

  it("has no row when there is nothing, and says when it could not load", () => {
    show([]);
    expect(screen.queryByRole("button", { name: "Photos and files" })).toBeNull();
    const refetch = vi.fn();
    show([], false, { isError: true, refetch });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledOnce();
  });
});
