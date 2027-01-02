import { describe, expect, it } from "vitest";

import { makeTranslate } from "@/i18n/translate";
import type { ConversationSnippet } from "@/lib/api/types";

import { previewFromSnippet, previewLine } from "./message-preview";

const line = (changes: Partial<ConversationSnippet>, locale: "en" | "fr-CA" = "en") =>
  previewLine(previewFromSnippet({
    id: "m1", direction: "outbound", body: "On our way", created_at: "2026-11-01T12:00:00Z",
    has_attachments: false, attachment_count: 0, attachment_kind: null, ...changes,
  }), makeTranslate(locale));

describe(previewLine, () => {
  it("says who on our side said it, and that nobody did when the app sent it", () => {
    expect(line({})).toBe("You: On our way");
    expect(line({ automated: true })).toBe("Automatic: On our way");
    expect(line({ automated: true }, "fr-CA")).toBe("Automatique : On our way");
    expect(line({ direction: "inbound" })).toBe("On our way");
  });

  it("names the colleague who sent it, and keeps \"You\" for the reader", () => {
    expect(line({ sent_by_name: "Sam Rivera" })).toBe("Sam: On our way");
    expect(line({ sent_by_name: "Sam Rivera" }, "fr-CA")).toBe("Sam : On our way");
    expect(line({ sent_by_name: "" })).toBe("Teammate: On our way");
    expect(line({ sent_by_name: null })).toBe("You: On our way");
    expect(line({ sent_by_name: "Sam Rivera", automated: true })).toBe("Automatic: On our way");
  });
});
