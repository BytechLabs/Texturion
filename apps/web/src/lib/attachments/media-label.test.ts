/**
 * Inbox attachment wording. The founder's report was a voice message shown as
 * "Photo", so the naming rules are pinned here: every kind gets its own noun,
 * counts pluralize, and a mixed or unknown set falls back to the neutral word
 * rather than guessing.
 */
import { describe, expect, it } from "vitest";

import { makeTranslate } from "@/i18n/translate";

import { attachmentLabel, sharedMediaKind } from "./media-label";

const en = makeTranslate("en");

describe(attachmentLabel, () => {
  it("names an audio clip an audio message, never a photo", () => {
    expect(attachmentLabel("audio", 1, en)).toBe("Audio message");
    expect(attachmentLabel("audio", 1, en)).not.toContain("Photo");
  });

  it("names each kind", () => {
    expect(attachmentLabel("image", 1, en)).toBe("Photo");
    expect(attachmentLabel("video", 1, en)).toBe("Video");
    expect(attachmentLabel("contact", 1, en)).toBe("Contact card");
    expect(attachmentLabel("calendar", 1, en)).toBe("Calendar invite");
    expect(attachmentLabel("document", 1, en)).toBe("PDF");
    expect(attachmentLabel("text", 1, en)).toBe("Text file");
    expect(attachmentLabel("file", 1, en)).toBe("Attachment");
  });

  it("pluralizes with the count", () => {
    expect(attachmentLabel("image", 3, en)).toBe("3 photos");
    expect(attachmentLabel("audio", 2, en)).toBe("2 audio messages");
    expect(attachmentLabel("document", 2, en)).toBe("2 PDFs");
    expect(attachmentLabel("file", 4, en)).toBe("4 attachments");
  });

  it("falls back to the neutral noun for an unknown kind", () => {
    expect(attachmentLabel(null, 1, en)).toBe("Attachment");
    expect(attachmentLabel(null, 2, en)).toBe("2 attachments");
  });

  it("never reads as zero (a labelled row always has at least one)", () => {
    expect(attachmentLabel("image", 0, en)).toBe("Photo");
  });
});

it("names them in French for a French reader (#228)", () => {
  const fr = makeTranslate("fr-CA");
  expect(attachmentLabel("audio", 1, fr)).toBe("Message audio");
  expect(attachmentLabel("image", 2, fr)).toBe("2 photos");
  expect(attachmentLabel("contact", 2, fr)).toBe("2 fiches de contact");
  expect(attachmentLabel(null, 3, fr)).toBe("3 pièces jointes");
});

describe(sharedMediaKind, () => {
  it("returns the kind when every attachment agrees", () => {
    expect(sharedMediaKind(["image", "image"])).toBe("image");
    expect(sharedMediaKind(["audio"])).toBe("audio");
  });

  it("returns null for a mixed set (caller uses the neutral noun)", () => {
    expect(sharedMediaKind(["image", "audio"])).toBeNull();
  });

  it("returns null for nothing at all", () => {
    expect(sharedMediaKind([])).toBeNull();
  });
});
