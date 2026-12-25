// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { keys } from "@/lib/api/keys";
import { useTask } from "@/lib/api/tasks";
import type { TaskAttachmentItem } from "@/lib/api/types";
import { ShareJobPhotos } from "./share-job-photos";

/** D222: the customer gets their photos in one press, and the link can be turned off on any visit. */

const { apiFetch, toast } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "c-1" }));

const UNTIL = "2026-08-08T12:00:00.000Z";

function photo(source: TaskAttachmentItem["source"]) {
  return { id: "a-1", kind: "image", source, note_id: "n-1" };
}

function show(over: Record<string, unknown> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  queryClient.setQueryData(keys.tasks.detail("c-1", "t-1"), {
    id: "t-1",
    conversation_id: "conv-1",
    contact: { name: "Maria" },
    attachments: [photo("note")],
    photo_share: null,
    ...over,
  });
  function Shown() {
    const { data } = useTask("t-1");
    return data ? <ShareJobPhotos task={data} /> : null;
  }
  render(
    <QueryClientProvider client={queryClient}>
      <Shown />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  apiFetch.mockResolvedValue({ expires_at: UNTIL, url: "https://x.test/photos/abc" });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function choose(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: "More ways to share" }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name }));
}

describe("giving a customer their photos", () => {
  it("texts them in one press, then says until when the link works", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Text the photos to Maria" }));
    await screen.findByText("Shared until Aug 8, 2026");
    expect(apiFetch).toHaveBeenCalledWith("/v1/tasks/t-1/photos/send", { method: "POST", companyId: "c-1" });
    expect(toast.success).toHaveBeenCalledWith("Photos sent.");
    expect(screen.queryByRole("button", { name: "Text the photos to Maria" })).toBeNull();
    choose("Text the photos to Maria");
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
  });

  it("offers only the link when there is no conversation to text in", () => {
    show({ conversation_id: null, contact: null });
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Copy link"]);
  });

  it("offers nothing for photos the customer sent themselves", () => {
    show({ attachments: [photo("mms")] });
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("turns off a link somebody made on an earlier visit", async () => {
    show({ photo_share: { expires_at: UNTIL, text: "sent" } });
    choose("Stop sharing");
    await waitFor(() => expect(screen.queryByText(/Shared until/)).toBeNull());
    expect(apiFetch).toHaveBeenCalledWith("/v1/tasks/t-1/photos/share", { method: "DELETE", companyId: "c-1" });
  });

  it("keeps the button for a link nobody texted, and says a text that didn't arrive", () => {
    show({ photo_share: { expires_at: UNTIL, text: null } });
    expect(screen.getByRole("button", { name: "Text the photos to Maria" })).toBeInstanceOf(Element);
    expect(screen.queryByText(/Shared until|delivered/)).toBeNull();
    cleanup();
    show({ photo_share: { expires_at: UNTIL, text: "failed" } });
    expect(screen.getByText("The photos weren't delivered.")).toBeInstanceOf(Element);
    expect(screen.getByRole("button", { name: "Text the photos to Maria" })).toBeInstanceOf(Element);
  });

  it("shows the link to copy by hand when the browser refuses", async () => {
    vi.stubGlobal("ClipboardItem", undefined);
    show();
    choose("Copy link");
    await screen.findByText("https://x.test/photos/abc");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("says when nothing was sent, and leaves the press where it was", async () => {
    apiFetch.mockRejectedValue(new Error("offline"));
    show();
    fireEvent.click(screen.getByRole("button", { name: "Text the photos to Maria" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't send the photos. Try again."));
    expect(screen.getByRole("button", { name: "Text the photos to Maria" }).hasAttribute("disabled")).toBe(false);
  });
});
