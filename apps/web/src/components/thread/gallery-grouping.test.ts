import { describe, expect, it } from "vitest";

import { makeTranslate } from "@/i18n/translate";
import type { GalleryItem } from "@/lib/api/types";

import {
  fileLabel,
  formatBytes,
  itemsForTab,
} from "./gallery-grouping";

const t = makeTranslate("en");

function item(partial: Partial<GalleryItem>): GalleryItem {
  return {
    id: "id",
    source: "mms",
    kind: "image",
    file_name: null,
    content_type: "image/jpeg",
    size_bytes: null,
    created_at: "2026-07-02T10:00:00+00:00",
    url: "https://example/x",
    ...partial,
  };
}

describe(itemsForTab, () => {
  it("splits on the API's own kind field", () => {
    const items = [
      item({ id: "a", kind: "image" }),
      item({ id: "b", kind: "file" }),
      item({ id: "c", kind: "image" }),
    ];
    expect(itemsForTab(items, "images").map((i) => i.id)).toEqual(["a", "c"]);
    expect(itemsForTab(items, "files").map((i) => i.id)).toEqual(["b"]);
  });
});

describe(formatBytes, () => {
  it("scales B / KB / MB and null-guards", () => {
    expect(formatBytes(null, "en")).toBeNull();
    expect(formatBytes(512, "en")).toBe("512 B");
    expect(formatBytes(2048, "en")).toBe("2.0 KB");
    expect(formatBytes(5 * 1024 * 1024, "en")).toBe("5.0 MB");
    expect(formatBytes(5 * 1024 * 1024, "fr-CA")).toBe("5,0 Mo");
    expect(formatBytes(412 * 1024, "fr-CA")).toBe("412 ko");
  });
});

describe(fileLabel, () => {
  it("prefers the stored name, else says what it is", () => {
    expect(fileLabel(item({ file_name: "quote.pdf" }), t)).toBe("quote.pdf");
    expect(fileLabel(item({ file_name: null, kind: "file", content_type: "application/pdf" }), t)).toBe(
      "PDF file",
    );
    expect(fileLabel(item({ file_name: null, content_type: "image/jpeg" }), t)).toBe("Photo");
    expect(fileLabel(item({ file_name: null, kind: "file", content_type: null }), t)).toBe("File");
  });
});
