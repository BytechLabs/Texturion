import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchContactsExport, triggerBlobDownload } from "./contacts-export";
import { createApiClient } from "./core";
import { fetchInputUrl } from "./test-support";

function csvResponse(body: string, disposition?: string): Response {
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      ...(disposition && { "Content-Disposition": disposition }),
    },
  });
}

function server(response: Response) {
  const fetch = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => response);
  const request = createApiClient({
    baseUrl: "https://api.loonext.test",
    getAccessToken: async () => "test-token",
    fetch,
  });
  return { request, sent: () => new URL(fetchInputUrl(fetch.mock.calls[0][0])) };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the contacts as a file", () => {
  it("holds what the search shows, with the mark Excel needs", async () => {
    const { request, sent } = server(csvResponse("\uFEFFname\nAda\n", 'attachment; filename="crew.csv"'));
    const { blob, filename } = await fetchContactsExport(request, "company-1", { q: "  ada  " });
    expect(sent().pathname + sent().search).toBe("/v1/contacts/export?q=ada");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xEF, 0xBB, 0xBF]);
    expect(filename).toBe("crew.csv");
  });

  it("narrows to a tag and to the picked contacts, and leaves an empty search out", async () => {
    const { request, sent } = server(csvResponse("name"));
    const { filename } = await fetchContactsExport(request, "company-1", {
      q: "  ", tagId: "tag-1", ids: ["c-1", "c-2"],
    });
    expect(Object.fromEntries(sent().searchParams)).toEqual({ tag_id: "tag-1", ids: "c-1,c-2" });
    expect(filename).toBe("contacts.csv");
  });

  it.each(["Oil", ""])("narrows to a custom field answered %j", async (value) => {
    const { request, sent } = server(csvResponse("name"));
    await fetchContactsExport(request, "company-1", { q: "", field: { key: "system", value } });
    expect(Object.fromEntries(sent().searchParams)).toEqual({ field: "system", value });
  });

  it("throws the server's error on a refusal", async () => {
    const { request } = server(
      Response.json({ error: { code: "forbidden", message: "You can't export here." } }, { status: 403 }),
    );
    await expect(fetchContactsExport(request, "company-1", { q: "" })).rejects.toMatchObject({
      name: "ApiError", code: "forbidden", message: "You can't export here.",
    });
  });
});

describe("triggerBlobDownload (browser download side effect)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("creates an object URL and clicks a download anchor, then cleans up", () => {
    const click = vi.fn();
    const remove = vi.fn();
    const anchor: Record<string, unknown> = { click, remove };
    const append = vi.fn();
    vi.stubGlobal("document", {
      createElement: vi.fn(() => anchor),
      body: { append },
    });
    const createObjectURL = vi.fn(() => "blob:fake");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });

    const blob = new Blob([`\uFEFFname,phone\n`], { type: "text/csv" });
    triggerBlobDownload(blob, "my-contacts.csv");

    expect(createObjectURL).toHaveBeenCalledExactlyOnceWith(blob);
    expect(anchor.download).toBe("my-contacts.csv");
    expect(anchor.href).toBe("blob:fake");
    expect(append).toHaveBeenCalledWith(anchor);
    expect(click).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:fake");
  });

  it("is a no-op outside the browser (no document)", () => {
    vi.stubGlobal("document", undefined);
    // Must not throw.
    expect(() =>
      triggerBlobDownload(new Blob(["x"]), "x.csv"),
    ).not.toThrow();
  });
});
