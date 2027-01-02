/**
 * @vitest-environment happy-dom
 */
import { fetchInputUrl } from "./test-support";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { createElement } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildAttachmentForm,
  validateAttachment,
} from "@/lib/attachments/validate";

import { uploadFilesSequentially } from "@/lib/attachments/upload-chain";

// The pure invalidation helper lives in its own module (importable WITHOUT
// attachments.ts's hook/client/env graph), so this is a plain static import —
// no dynamic import + env-stub dance, which used to blow the 5s timeout when
// evaluating that heavy graph under parallel load.
import {
  hideFileFromThread,
  holdFileInThread,
  invalidateAfterNoteUpload,
  showFileOnNote,
} from "./attachment-invalidation";
import {
  useAttachmentUrl,
  useDeleteAttachment,
  useReportAttachment,
} from "./attachments";
import { createApiClient } from './core';
import type { RequestOptions } from './core';
import { useAttachmentGallery } from "./gallery";
import { keys } from "./keys";
import type { ThreadData } from "./cache";
import type { Attachment, AttachmentUrl, ConversationDetail, Message } from "./types";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock(import("./client"), () => ({
  apiFetch: (path: string, options?: RequestOptions) => apiFetch(path, options),
}));
vi.mock(import("@/lib/company/provider"), () => ({ useCompanyId: () => "company-1" }));

/**
 * The upload hook (`useUploadAttachment`) is a thin React wrapper over two pure
 * pieces — `validateAttachment` (the client gate) and `buildAttachmentForm`
 * (the multipart body) — sent through the app's `createApiClient`. These tests
 * exercise exactly that composition with the HTTP edge stubbed by an injected
 * fetch (the same pattern as core.test.ts): what the multipart POST looks like
 * on the wire, that the 201 row parses, and that a rejected file never reaches
 * the network. D28: upload owners are notes-only. The staged-note-upload chain
 * (`uploadFilesSequentially`) and the delete request shape are covered the
 * same way — pure logic, injected edges, no DOM/react-query harness.
 */

function jsonResponse(status: number, body: unknown): Response {
  return Response.json(body, {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeClient(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
) {
  const fetchSpy = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) =>
      handler(fetchInputUrl(input), init),
  );
  const request = createApiClient({
    baseUrl: "https://api.loonext.test",
    getAccessToken: async () => "test-token",
    fetch: fetchSpy,
  });
  return { request, fetchSpy };
}

/** Reproduces the hook's mutationFn against the injected client. */
async function upload(
  request: ReturnType<typeof makeClient>["request"],
  args: {
    noteId: string;
    file: File;
    currentCount?: number;
  },
): Promise<Attachment> {
  const check = validateAttachment(args.file, args.currentCount ?? 0);
  if (!check.ok) throw new Error(check.reason);
  return request<Attachment>("/v1/attachments", {
    method: "POST",
    companyId: "company-1",
    formData: buildAttachmentForm("note", args.noteId, args.file),
  });
}

const ROW: Attachment = {
  id: "att-1",
  owner_type: "note",
  owner_id: "note-9",
  conversation_id: "conv-3",
  file_name: "quote.pdf",
  content_type: "application/pdf",
  size_bytes: 3,
  created_at: "2026-07-03T10:00:00Z",
};

describe("attachment upload — multipart request shape", () => {
  it("POSTs multipart with owner_type='note'/owner_id/file and no JSON content-type", async () => {
    const { request, fetchSpy } = makeClient(() => jsonResponse(201, ROW));
    const file = new File([new Uint8Array([1, 2, 3])], "quote.pdf", {
      type: "application/pdf",
    });

    const row = await upload(request, {
      noteId: "note-9",
      file,
    });

    const [[url, init]] = fetchSpy.mock.calls;
    expect(fetchInputUrl(url)).toBe("https://api.loonext.test/v1/attachments");
    expect(init?.method).toBe("POST");

    const headers = init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer test-token");
    expect(headers["X-Company-Id"]).toBe("company-1");
    // The browser must set the multipart boundary — the client never forces
    // a JSON content-type for a FormData body.
    expect(headers["Content-Type"]).toBeUndefined();

    const body = init?.body as FormData;
    expect(body).toBeInstanceOf(FormData);
    expect(body.get("owner_type")).toBe("note");
    expect(body.get("owner_id")).toBe("note-9");
    expect((body.get("file") as File).name).toBe("quote.pdf");

    // The parsed 201 row is returned unchanged for the cache/render.
    expect(row).toEqual(ROW);
  });

  it("surfaces the API validation_failed message (25 MB / type) verbatim", async () => {
    const { request } = makeClient(() =>
      jsonResponse(422, {
        error: {
          code: "validation_failed",
          message: "file: exceeds the 26214400-byte limit.",
        },
      }),
    );
    await expect(
      upload(request, {
        noteId: "note-9",
        file: new File([new Uint8Array([1])], "x.pdf", {
          type: "application/pdf",
        }),
      }),
    ).rejects.toMatchObject({
      code: "validation_failed",
      status: 422,
      message: "file: exceeds the 26214400-byte limit.",
    });
  });

  it("surfaces the D30 storage-budget 409 conflict verbatim", async () => {
    const { request } = makeClient(() =>
      jsonResponse(409, {
        error: {
          code: "conflict",
          message:
            "Your plan's 5 GB attachment storage is full — delete some files to free space.",
        },
      }),
    );
    await expect(
      upload(request, {
        noteId: "note-9",
        file: new File(["x"], "x.pdf", { type: "application/pdf" }),
      }),
    ).rejects.toMatchObject({
      code: "conflict",
      status: 409,
      message: /5 GB attachment storage is full/,
    });
  });
});

describe("attachment upload — client gate short-circuits the network", () => {
  it("never calls fetch when the file is over 25 MB", async () => {
    const { request, fetchSpy } = makeClient(() => jsonResponse(201, ROW));
    // A 26 MB File without allocating 26 MB: stub the size getter.
    const big = new File([new Uint8Array([0])], "huge.pdf", {
      type: "application/pdf",
    });
    Object.defineProperty(big, "size", { value: 26 * 1024 * 1024 });

    await expect(
      upload(request, { noteId: "note-9", file: big }),
    ).rejects.toThrow(/25 MB/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("never calls fetch for a disallowed type", async () => {
    const { request, fetchSpy } = makeClient(() => jsonResponse(201, ROW));
    const exe = new File([new Uint8Array([1])], "run.exe", {
      type: "application/x-msdownload",
    });
    await expect(
      upload(request, { noteId: "note-1", file: exe }),
    ).rejects.toThrow(/isn't allowed/i);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("never calls fetch once the per-owner cap is reached", async () => {
    const { request, fetchSpy } = makeClient(() => jsonResponse(201, ROW));
    await expect(
      upload(request, {
        noteId: "note-9",
        file: new File([new Uint8Array([1])], "x.pdf", {
          type: "application/pdf",
        }),
        currentCount: 10,
      }),
    ).rejects.toThrow(/up to 10/i);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("uploadFilesSequentially (the staged-note-upload chain, D28)", () => {
  const file = (name: string) =>
    new File(["x"], name, { type: "application/pdf" });

  it("uploads every file in order and reports the count", async () => {
    const seen: string[] = [];
    const uploadOne = vi.fn(async (f: File) => {
      seen.push(f.name);
    });

    const result = await uploadFilesSequentially(uploadOne, [
      file("a.pdf"),
      file("b.pdf"),
      file("c.pdf"),
    ]);

    expect(result).toEqual({ uploaded: 3, failed: [] });
    expect(seen).toEqual(["a.pdf", "b.pdf", "c.pdf"]);
  });

  it("runs strictly sequentially — one upload at a time", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const uploadOne = async () => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => { setTimeout(resolve, 0); });
      inFlight -= 1;
    };

    await uploadFilesSequentially(uploadOne, [file("a"), file("b"), file("c")]);
    expect(maxInFlight).toBe(1);
  });

  it("collects a partial failure without dropping the rest of the batch", async () => {
    const uploadOne = async (f: File) => {
      if (f.name === "b.pdf") {
        throw new Error("file: content does not match its declared type.");
      }
    };

    const result = await uploadFilesSequentially(uploadOne, [
      file("a.pdf"),
      file("b.pdf"),
      file("c.pdf"),
    ]);

    expect(result.uploaded).toBe(2);
    expect(result.failed).toEqual([
      {
        file: expect.objectContaining({ name: "b.pdf" }),
        name: "b.pdf",
        message: "file: content does not match its declared type.",
      },
    ]);
  });

  it("never rejects — even when every upload throws non-Errors", async () => {
    const uploadOne = vi.fn().mockRejectedValue("boom");
    const result = await uploadFilesSequentially(uploadOne, [file("a.pdf")]);
    expect(result.uploaded).toBe(0);
    expect(result.failed).toEqual([
      {
        file: expect.objectContaining({ name: "a.pdf" }),
        name: "a.pdf",
        message: "That file didn't upload. Try again.",
      },
    ]);
  });

  it("handles an empty staged list as a no-op", async () => {
    const uploadOne = vi.fn();
    const result = await uploadFilesSequentially(uploadOne, []);
    expect(result).toEqual({ uploaded: 0, failed: [] });
    expect(uploadOne).not.toHaveBeenCalled();
  });
});

describe("attachment delete — request shape (D19 soft-delete / D30 free space)", () => {
  it("DELETEs /v1/attachments/:id and resolves on 204", async () => {
    const { request, fetchSpy } = makeClient(
      () => new Response(null, { status: 204 }),
    );

    await request<undefined>("/v1/attachments/att-1", {
      method: "DELETE",
      companyId: "company-1",
    });

    const [[url, init]] = fetchSpy.mock.calls;
    expect(fetchInputUrl(url)).toBe("https://api.loonext.test/v1/attachments/att-1");
    expect(init?.method).toBe("DELETE");
    const headers = init?.headers as Record<string, string>;
    expect(headers["X-Company-Id"]).toBe("company-1");
  });

  it("surfaces not_found for an already-deleted or foreign row", async () => {
    const { request } = makeClient(() =>
      jsonResponse(404, {
        error: { code: "not_found", message: "No such attachment." },
      }),
    );
    await expect(
      request<undefined>("/v1/attachments/att-9", {
        method: "DELETE",
        companyId: "company-1",
      }),
    ).rejects.toMatchObject({ code: "not_found", status: 404 });
  });
});

/**
 * The upload cache-invalidation contract (finding #9). Both upload hooks —
 * `useUploadAttachment.onSuccess` and `useUploadNoteFiles.onSettled` — delegate
 * to the same `invalidateAfterNoteUpload`, so testing that helper against a real
 * QueryClient proves both paths refresh the same read surfaces. The regression:
 * a note-file upload used to skip the conversation attachments gallery root
 * (only delete invalidated it), leaving the in-session gallery stale.
 */
describe("invalidateAfterNoteUpload — the note-file upload invalidation set", () => {
  const companyId = "company-1";
  const noteId = "note-9";

  it("invalidates the note's own attachment list, the tasks root, and the gallery root", () => {
    const qc = new QueryClient();
    // Seed one live query under each root the upload must refresh, plus a
    // second company's gallery that must stay untouched (company-scoped keys).
    qc.setQueryData(keys.ownerAttachments(companyId, "note", noteId), {
      data: [],
    });
    qc.setQueryData(keys.tasks.checklist(companyId, "conv-3"), []);
    qc.setQueryData(keys.conversations.attachments(companyId, "conv-3"), {
      data: [],
    });
    qc.setQueryData(keys.conversations.attachments("other-co", "conv-3"), {
      data: [],
    });

    invalidateAfterNoteUpload(qc, companyId, noteId);

    const invalidated = (queryKey: readonly unknown[]) =>
      qc.getQueryCache().find({ queryKey })?.state.isInvalidated ?? false;

    expect(invalidated(keys.ownerAttachments(companyId, "note", noteId))).toBe(
      true,
    );
    expect(invalidated(keys.tasks.checklist(companyId, "conv-3"))).toBe(true);
    // The gallery root — the arm this bug missed — reaches every conversation's
    // gallery in this company via prefix match.
    expect(
      invalidated(keys.conversations.attachments(companyId, "conv-3")),
    ).toBe(true);
    // Another tenant's identical-shaped gallery is left alone.
    expect(
      invalidated(keys.conversations.attachments("other-co", "conv-3")),
    ).toBe(false);
  });

  it("invalidates the gallery root exactly (no conversation id — every gallery)", () => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, "invalidateQueries");

    invalidateAfterNoteUpload(qc, companyId, noteId);

    // The gallery invalidation must target the root prefix, not one
    // conversation — the same key `useDeleteAttachment` uses — so it reaches
    // whichever conversation's gallery is currently open.
    expect(spy).toHaveBeenCalledWith({
      queryKey: [companyId, "conversations", "attachments"],
    });
  });
});

describe("a note's files in the open thread", () => {
  const file: Attachment = {
    id: "file-1",
    owner_type: "note",
    owner_id: "note-9",
    conversation_id: "conv-3",
    file_name: "gauge.jpg",
    content_type: "image/jpeg",
    size_bytes: 9,
    created_at: "2026-12-01T10:00:00Z",
  };
  const messages = [{ id: "note-9", attachments: [] }, { id: "text-1", attachments: [] }] as unknown as Message[];

  function openThread() {
    const qc = new QueryClient();
    qc.setQueryData(keys.thread("company-1", "conv-3"), {
      pages: [{ data: messages, next_cursor: null }],
      pageParams: [null],
    });
    qc.setQueryData(keys.conversations.detail("company-1", "conv-3"), {
      messages: { data: messages, next_cursor: null },
    });
    const shown = () => {
      const [page] = qc.getQueryData<ThreadData>(keys.thread("company-1", "conv-3"))?.pages ?? [];
      const detail = qc.getQueryData<ConversationDetail>(keys.conversations.detail("company-1", "conv-3"));
      return [page?.data, detail?.messages.data].map((list) =>
        list?.map((message) => message.attachments?.map(({ id }) => id)),
      );
    };
    return { qc, shown };
  }

  it("shows an uploaded file once, on its own note, and takes a deleted one off", () => {
    const { qc, shown } = openThread();
    showFileOnNote(qc, "company-1", "note-9", file);
    // The live update may have brought the same file in already.
    showFileOnNote(qc, "company-1", "note-9", file);
    expect(shown()).toEqual([[["file-1"], []], [["file-1"], []]]);

    hideFileFromThread(qc, "company-1", "file-1");
    expect(shown()).toEqual([[[], []], [[], []]]);
  });

  it("keeps a reported file in its place, on hold, until it is released", () => {
    const { qc, shown } = openThread();
    const held = () =>
      qc.getQueryData<ThreadData>(keys.thread("company-1", "conv-3"))?.pages[0]?.data[0]?.attachments?.[0]
        ?.quarantined_at;
    showFileOnNote(qc, "company-1", "note-9", file);
    holdFileInThread(qc, "company-1", "file-1", true);
    expect(shown()).toEqual([[["file-1"], []], [["file-1"], []]]);
    expect(held()).toEqual(expect.any(String));

    holdFileInThread(qc, "company-1", "file-1", false);
    expect(held()).toBeNull();
  });
});

describe("useAttachmentUrl: cached for the URL's own lifetime", () => {
  const COMPANY = "company-1";
  let minted = 0;
  let refuse = new Set<string>();

  beforeEach(() => {
    minted = 0;
    refuse = new Set();
    apiFetch.mockReset();
    apiFetch.mockImplementation(async (path: string, options: RequestOptions = {}) => {
      if (path !== "/v1/attachments/urls") return undefined;
      const {items} = (options.body as { items: { id: string; variant: string }[] });
      minted += items.length;
      return {
        data: items
          .filter((item) => !refuse.has(item.id))
          .map((item) => ({
            id: item.id,
            requested_variant: item.variant,
            variant: item.variant,
            url: `https://storage.test/${item.id}-${item.variant}-${minted}`,
            expires_at: "2026-11-13T12:00:00.000Z",
            ttl_seconds: 3600,
          })),
        errors: items
          .filter((item) => refuse.has(item.id))
          .map((item) => ({
            id: item.id,
            requested_variant: item.variant,
            code: "forbidden",
            message: "This file is on hold.",
          })),
      };
    });
  });
  afterEach(cleanup);

  function harness() {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: queryClient }, children);
    return { queryClient, wrapper };
  }

  function seed(
    queryClient: QueryClient,
    id: string,
    url: AttachmentUrl,
    ageMs: number,
    variant: "preview" | "original" = "preview",
  ) {
    queryClient.setQueryData(keys.attachmentUrl(COMPANY, id, variant), url, {
      updatedAt: Date.now() - ageMs,
    });
  }

  const MMS: AttachmentUrl = {
    url: "https://storage.test/cached",
    expires_at: "2026-11-13T12:00:00.000Z",
    ttl_seconds: 3600,
    variant: "original",
  };
  const batchCalls = () =>
    apiFetch.mock.calls.filter(([path]) => path === "/v1/attachments/urls");

  it("reuses a 30-minute-old MMS URL without asking again", async () => {
    const { queryClient, wrapper } = harness();
    seed(queryClient, "att-1", MMS, 30 * 60_000);

    const { result } = renderHook(() => useAttachmentUrl("att-1"), { wrapper });

    expect(result.current.data?.url).toBe("https://storage.test/cached");
    expect(result.current.isStale).toBe(false);
    await new Promise((resolve) => { setTimeout(resolve, 40); });
    expect(batchCalls()).toHaveLength(0);
    expect(
      queryClient.getQueryCache().find({ queryKey: keys.attachmentUrl(COMPANY, "att-1") })
        ?.options.gcTime,
    ).toBe(60 * 60_000);
  });

  it("goes stale a minute before the lifetime, and assumes 300 s when none is sent", async () => {
    const { queryClient, wrapper } = harness();
    const oldWorker: AttachmentUrl = { url: "https://storage.test/old", expires_at: "" };
    seed(queryClient, "mms", MMS, 58 * 60_000);
    seed(queryClient, "mms-late", MMS, 59 * 60_000 + 5000);
    seed(queryClient, "old-worker", oldWorker, 3 * 60_000);
    seed(queryClient, "old-worker-late", oldWorker, 4 * 60_000 + 5000);

    const { result } = renderHook(
      () => ({
        mms: useAttachmentUrl("mms"),
        mmsLate: useAttachmentUrl("mms-late"),
        oldWorker: useAttachmentUrl("old-worker"),
        oldWorkerLate: useAttachmentUrl("old-worker-late"),
      }),
      { wrapper },
    );

    expect(result.current.mms.isStale).toBe(false);
    expect(result.current.oldWorker.isStale).toBe(false);
    // Stale but still inside the lifetime, so it shows while it refreshes.
    expect(result.current.mmsLate.data?.url).toBe("https://storage.test/cached");
    expect(result.current.oldWorkerLate.data?.url).toBe("https://storage.test/old");
    await waitFor(() => expect(batchCalls()).toHaveLength(1));
    expect((batchCalls()[0][1] as RequestOptions).body).toEqual({
      items: [
        { id: "mms-late", variant: "preview" },
        { id: "old-worker-late", variant: "preview" },
      ],
    });
  });

  it("reports a URL within 30 s of expiry as pending and mints a new one", async () => {
    const { queryClient, wrapper } = harness();
    seed(queryClient, "att-1", MMS, 3_600_000 - 15_000);

    const { result } = renderHook(() => useAttachmentUrl("att-1"), { wrapper });

    expect(result.current.data).toBeUndefined();
    expect(result.current.isPending).toBe(true);
    await waitFor(() =>
      expect(result.current.data?.url).toBe("https://storage.test/att-1-preview-1"),
    );
  });

  it("re-mints a URL that runs out while it is on screen", async () => {
    const { queryClient, wrapper } = harness();
    seed(queryClient, "att-1", MMS, 0);
    const { result, rerender } = renderHook(() => useAttachmentUrl("att-1"), {
      wrapper,
    });
    expect(result.current.data?.url).toBe("https://storage.test/cached");

    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3_600_000 - 10_000);
    rerender();

    expect(result.current.data).toBeUndefined();
    await waitFor(() =>
      expect(result.current.data?.url).toBe("https://storage.test/att-1-preview-1"),
    );
  });

  it("stops refreshing a player's URL once the re-mint is refused", async () => {
    const { queryClient, wrapper } = harness();
    seed(queryClient, "att-1", MMS, 3_600_000 - 45_000, "original");
    refuse.add("att-1");

    const { result } = renderHook(
      () => useAttachmentUrl("att-1", true, "original", { refreshBeforeExpiry: true }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.error).toMatchObject({ code: "forbidden" }));
    await new Promise((resolve) => { setTimeout(resolve, 1500); });
    expect(batchCalls()).toHaveLength(1);
  });

  it("delete forgets only that file: its URLs and its row in cached lists", async () => {
    const { queryClient, wrapper } = harness();
    const row = (id: string): Attachment => ({ ...ROW, id, owner_id: "note-9" });
    seed(queryClient, "att-1", MMS, 0);
    seed(queryClient, "att-1", MMS, 0, "original");
    seed(queryClient, "att-2", MMS, 0);
    queryClient.setQueryData(keys.ownerAttachments(COMPANY, "note", "note-9"), {
      data: [row("att-1"), row("att-2")],
    });
    queryClient.setQueryData(keys.conversations.attachments(COMPANY, "conv-3"), {
      pages: [],
      pageParams: [],
    });

    const { result } = renderHook(() => useDeleteAttachment(), { wrapper });
    await act(() => result.current.mutateAsync({ attachmentId: "att-1" }));

    const find = (queryKey: readonly unknown[]) =>
      queryClient.getQueryCache().find({ queryKey, exact: true });
    expect(find(keys.attachmentUrl(COMPANY, "att-1"))).toBeUndefined();
    expect(find(keys.attachmentUrl(COMPANY, "att-1", "original"))).toBeUndefined();
    expect(find(keys.attachmentUrl(COMPANY, "att-2"))?.state.isInvalidated).toBe(false);
    expect(
      queryClient
        .getQueryData<{ data: Attachment[] }>(keys.ownerAttachments(COMPANY, "note", "note-9"))
        ?.data.map((attachment) => attachment.id),
    ).toEqual(["att-2"]);
    expect(
      find(keys.ownerAttachments(COMPANY, "note", "note-9"))?.state.isInvalidated,
    ).toBe(false);
    expect(
      find(keys.conversations.attachments(COMPANY, "conv-3"))?.state.isInvalidated,
    ).toBe(true);
  });

  it("report re-mints only that file, so its row turns held at once", async () => {
    const { queryClient, wrapper } = harness();
    queryClient.setQueryData(keys.ownerAttachments(COMPANY, "note", "note-9"), {
      data: [ROW],
    });
    const { result } = renderHook(
      () => ({
        reported: useAttachmentUrl("att-1"),
        other: useAttachmentUrl("att-2"),
        report: useReportAttachment(),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.other.data).toBeDefined());
    const otherUrl = result.current.other.data?.url;

    refuse.add("att-1");
    await act(() => result.current.report.mutateAsync({ attachmentId: "att-1" }));

    await waitFor(() =>
      expect(result.current.reported.error).toMatchObject({ code: "forbidden" }),
    );
    expect(batchCalls()).toHaveLength(2);
    expect((batchCalls()[1][1] as RequestOptions).body).toEqual({
      items: [{ id: "att-1", variant: "preview" }],
    });
    expect(result.current.other.data?.url).toBe(otherUrl);
    expect(
      queryClient.getQueryCache().find({
        queryKey: keys.ownerAttachments(COMPANY, "note", "note-9"),
      })?.state.isInvalidated,
    ).toBe(false);
  });

  it("the gallery reopened within 4 minutes reuses its page", async () => {
    const { queryClient, wrapper } = harness();
    apiFetch.mockImplementation(async () => ({ data: [], next_cursor: null }));

    const first = renderHook(() => useAttachmentGallery({ conversationId: "conv-3" }), { wrapper });
    await waitFor(() => expect(first.result.current.isSuccess).toBe(true));
    first.unmount();
    const again = renderHook(() => useAttachmentGallery({ conversationId: "conv-3" }), { wrapper });
    await new Promise((resolve) => { setTimeout(resolve, 40); });

    expect(again.result.current.isSuccess).toBe(true);
    expect(apiFetch).toHaveBeenCalledOnce();
    expect(
      queryClient
        .getQueryCache()
        .find({ queryKey: keys.conversations.attachments(COMPANY, "conv-3") })?.options.gcTime,
    ).toBe(4 * 60_000);
  });
});
