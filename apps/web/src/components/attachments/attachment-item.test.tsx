/**
 * @vitest-environment happy-dom
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RequestOptions } from "@/lib/api/core";
import type { AttachmentVariant } from "@/lib/api/types";
import { AttachmentItem } from './attachment-item';
import type { AttachmentLike } from './attachment-item';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api/client", () => ({
  apiFetch: (path: string, options?: RequestOptions) => apiFetch(path, options),
}));
vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "co-1",
  useActiveCompany: () => ({ companyId: "co-1", role: "member" }),
}));


type Item = { id: string; variant: AttachmentVariant };

// Never reset: the loaded-thumbnail memory outlives a test, so every URL is new.
let serial = 0;
let served: (requested: AttachmentVariant) => AttachmentVariant;
let refuse: Set<string>;

beforeEach(() => {
  served = (requested) => requested;
  refuse = new Set();
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (path: string, options: RequestOptions = {}) => {
    if (path !== "/v1/attachments/urls") throw new Error(`unexpected ${path}`);
    const { items } = (options.body as { items: Item[] });
    return {
      data: items
        .filter((item) => !refuse.has(item.id))
        .map(({ id, variant: requestedVariant }) => {
          const variant = served(requestedVariant);
          serial += 1;
          return {
            id,
            requested_variant: requestedVariant,
            variant,
            url: `https://storage.test/${id}-${requestedVariant}-${serial}`,
            expires_at: "2026-11-13T12:00:00.000Z",
            ttl_seconds: 300,
          };
        }),
      errors: items
        .filter((item) => refuse.has(item.id))
        .map((item) => ({
          id: item.id,
          requested_variant: item.variant,
          code: "forbidden",
          message: "This file was reported and is on hold.",
        })),
    };
  });
});

// Testing Library's automatic cleanup requires Vitest globals.
afterEach(cleanup);

const batches = () =>
  apiFetch.mock.calls.map(([, options]) => (options as RequestOptions).body);

function renderWith(ui: ReactNode, queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
})) {
  return {
    queryClient,
    ...render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>),
  };
}

const PHOTO: AttachmentLike = {
  id: "photo",
  file_name: "site.jpg",
  content_type: "image/jpeg",
  size_bytes: 2048,
  created_at: "2026-11-13T09:00:00Z",
};
const QUOTE: AttachmentLike = {
  id: "quote",
  file_name: "quote.pdf",
  content_type: "application/pdf",
  size_bytes: 2048,
  created_at: "2026-11-13T09:00:00Z",
};

describe("AttachmentItem image row", () => {
  it("shows a remounted chip at once, without the pulse", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const first = renderWith(<AttachmentItem attachment={PHOTO} />, queryClient);
    await waitFor(() => expect(first.container.querySelector("img")).not.toBeNull());
    const img = first.container.querySelector("img")!;
    expect(img.getAttribute("decoding")).toBe("async");
    fireEvent.load(img);
    first.unmount();

    const again = renderWith(<AttachmentItem attachment={PHOTO} />, queryClient);

    expect(again.container.querySelector(".animate-pulse")).toBeNull();
    expect(again.container.querySelector("img")?.className).toContain("opacity-100");
  });

  it("opens the lightbox without a second mint when the chip already has the original", async () => {
    served = () => "original";
    const { container } = renderWith(<AttachmentItem attachment={PHOTO} />);
    await waitFor(() => expect(container.querySelector("img")).not.toBeNull());
    fireEvent.load(container.querySelector("img")!);

    fireEvent.click(screen.getByRole("button", { name: "Open site.jpg" }));
    await waitFor(() => expect(screen.getByRole("dialog")).toBeInstanceOf(Element));
    await new Promise((resolve) => { setTimeout(resolve, 40); });

    expect(batches()).toHaveLength(1);
  });

  it("asks for the original when the chip was a preview", async () => {
    const { container } = renderWith(<AttachmentItem attachment={PHOTO} />);
    await waitFor(() => expect(container.querySelector("img")).not.toBeNull());
    fireEvent.load(container.querySelector("img")!);

    fireEvent.click(screen.getByRole("button", { name: "Open site.jpg" }));

    await waitFor(() => expect(batches()).toHaveLength(2));
    expect(batches()[1]).toEqual({ items: [{ id: "photo", variant: "original" }] });
  });
});

describe("AttachmentItem file row", () => {
  it("turns held when a link near expiry is refused on the click", async () => {
    renderWith(<AttachmentItem attachment={QUOTE} />);
    const link = await screen.findByRole("link", { name: "Download quote.pdf" });
    const tab = { opener: window as unknown, location: { href: "" }, close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 300_000 - 45_000);
    refuse.add("quote");

    let prevented = false;
    document.addEventListener(
      "click",
      (event) => {
        prevented = event.defaultPrevented;
        event.preventDefault();
      },
      { once: true },
    );
    fireEvent.click(link);

    expect(prevented).toBe(true);
    await waitFor(() => expect(tab.close).toHaveBeenCalled());
    await expect(
      screen.findByRole("button", { name: "quote.pdf, On hold" }),
    ).resolves.toBeInstanceOf(Element);
    expect(batches()).toEqual([
      { items: [{ id: "quote", variant: "original" }] },
      { items: [{ id: "quote", variant: "original" }] },
    ]);
  });
});

describe("a video in a note (D343)", () => {
  const video: AttachmentLike = {
    id: "video-1",
    file_name: "pump.mp4",
    content_type: "video/mp4",
    size_bytes: 9_000_000,
    created_at: "2027-01-01T15:00:00.000Z",
  };
  const show = (attachment = video) =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AttachmentItem attachment={attachment} />
      </QueryClientProvider>,
    );

  it("fetches nothing before somebody plays it", async () => {
    show();
    expect(apiFetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Play pump.mp4" }));
    await waitFor(() => expect(document.querySelector("video")?.src).toContain("video-1-original"));
  });

  it("shows its still, and fetches no more of it before somebody plays it", async () => {
    show({ ...video, has_preview: true });
    await waitFor(() => expect(document.querySelector("img")?.src).toContain("video-1-preview"));
    expect(apiFetch).toHaveBeenCalledOnce();
  });

  it("says why a reported one doesn't play", async () => {
    refuse.add("video-1");
    show();
    fireEvent.click(screen.getByRole("button", { name: "Play pump.mp4" }));
    await screen.findByText("This file was reported and is on hold.");
    expect(screen.queryByText("Didn't load. Retry")).toBeNull();
  });

  it("offers the download when this browser can't play it", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Play pump.mp4" }));
    const player = await waitFor(() => {
      const found = document.querySelector("video");
      if (!found) throw new Error("no player yet");
      return found;
    });
    Object.defineProperty(player, "error", { value: { code: 4 } });
    fireEvent.error(player);
    await expect(screen.findByText("This video doesn't play here. Download it to watch it.")).resolves.toBeInstanceOf(Element);
  });
});
