import { describe, expect, it } from "vitest";

import { DEFAULT_LOCALE } from "@loonext/shared";

import { makeTranslate } from "@/i18n/translate";
import type { TrashRow } from "@/lib/api/trash";

import { daysLeft, daysLeftLabel, detailLabel, kindLabel, purgeLabel, whoLabel } from "./trash-row";

const t = makeTranslate(DEFAULT_LOCALE);
const NOW = new Date("2026-11-10T12:00:00.000Z");
const base = {
  id: "r-1",
  deleted_at: "2026-11-01T12:00:00.000Z",
  deleted_by_user_id: "u-1",
  purge_after: "2026-12-01T12:00:00.000Z",
};

describe(daysLeft, () => {
  it("counts whole days, rounding up", () => {
    expect(daysLeft("2026-12-10T12:00:00.000Z", NOW)).toBe(30);
    expect(daysLeft("2026-11-12T11:00:00.000Z", NOW)).toBe(2);
  });

  it("says 'within a day' rather than '1 day' when less than a day remains", () => {
    expect(daysLeft("2026-11-10T20:00:00.000Z", NOW)).toBe(0);
    expect(daysLeftLabel("2026-11-10T20:00:00.000Z", t, NOW)).toBe(
      "Erased within a day",
    );
  });

  it("is zero once the date has passed", () => {
    expect(daysLeft("2026-11-01T00:00:00.000Z", NOW)).toBe(0);
  });

  it("uses the singular and plural forms", () => {
    expect(daysLeftLabel("2026-11-11T12:00:00.000Z", t, NOW)).toBe("1 day left");
    expect(daysLeftLabel("2026-11-20T12:00:00.000Z", t, NOW)).toBe("10 days left");
  });
});

describe("row labels", () => {
  const conversation: TrashRow = {
    ...base,
    kind: "conversation",
    conversation: { contact_name: "Dana Rivera", contact_phone: "+12125550123", message_count: 1 },
  };
  const note: TrashRow = {
    ...base,
    kind: "message",
    message: {
      contact_name: null,
      contact_phone: "+12125550123",
      conversation_id: "c-1",
      direction: "note",
      snippet: "Gate code is 1234",
    },
  };

  it("names the kind, telling a note from a message", () => {
    expect(kindLabel(conversation, t)).toBe("Conversation");
    expect(kindLabel(note, t)).toBe("Note");
  });

  it("falls back from name to number to unknown", () => {
    expect(whoLabel(conversation, t)).toBe("Dana Rivera");
    expect(whoLabel(note, t)).toContain("555");
    expect(
      whoLabel(
        { ...conversation, conversation: { contact_name: null, contact_phone: null, message_count: 0 } },
        t,
      ),
    ).toBe("Unknown contact");
  });

  it("describes what is inside", () => {
    expect(detailLabel(conversation, t)).toBe("1 message");
    expect(detailLabel(note, t)).toBe("“Gate code is 1234”");
    expect(
      detailLabel(
        {
          ...base,
          kind: "call",
          call: {
            contact_name: null,
            contact_phone: null,
            outcome: "answered",
            started_at: base.deleted_at,
            has_voicemail: true,
          },
        },
        t,
      ),
    ).toBe("Answered. Includes a voicemail");
    expect(
      detailLabel(
        {
          ...base,
          kind: "voicemail",
          voicemail: {
            contact_name: null,
            contact_phone: null,
            started_at: base.deleted_at,
            voicemail_seconds: 42,
          },
        },
        t,
      ),
    ).toBe("Voicemail, 42 sec");
  });

  describe("a file", () => {
    const file = (over: object): TrashRow => ({
      ...base,
      kind: "file",
      file: {
        contact_name: "Dana Rivera",
        contact_phone: "+12125550123",
        file_name: "quote.pdf",
        content_type: "application/pdf",
        size_bytes: 2048,
        ...over,
      },
    });
    const photo = { file_name: "IMG_2231.jpg", content_type: "image/jpeg" };
    const nobody = { contact_name: null, contact_phone: null };

    it.each([
      ["a customer's document", {}, "File", "Dana Rivera", "quote.pdf"],
      ["one with no name", { file_name: null }, "File", "Dana Rivera", "File"],
      ["a customer's photo", photo, "Photo", "Dana Rivera", "Photo"],
      ["a photo from a number", { ...photo, contact_name: null }, "Photo", "(212) 555-0123", "Photo"],
      ["a document with no customer", nobody, "File", "quote.pdf", ""],
      ["a photo with no customer", { ...photo, ...nobody }, "Photo", "IMG_2231.jpg", "Photo"],
      ["neither", { ...photo, ...nobody, file_name: " " }, "Photo", "Photo", ""],
      ["one of an unknown type", { content_type: null }, "File", "Dana Rivera", "quote.pdf"],
    ])("%s", (_, over, kind, who, detail) => {
      const row = file(over);
      expect([kindLabel(row, t), whoLabel(row, t), detailLabel(row, t)]).toEqual([kind, who, detail]);
    });

    it("says what can't be brought back", () => {
      expect(purgeLabel(file(photo), t)).toBe("This photo can't be brought back.");
      expect(purgeLabel(file({}), t)).toBe("The file “quote.pdf” can't be brought back.");
      expect(purgeLabel(file({ file_name: null }), t)).toBe("This can't be brought back.");
    });
  });

  it("says in one sentence what can't be brought back, and about whom", () => {
    const text = (direction: "inbound" | "outbound"): TrashRow => ({
      ...base,
      kind: "message",
      message: { contact_name: "Dana Rivera", contact_phone: null, conversation_id: "c-1", direction, snippet: "Hi" },
    });
    expect(purgeLabel(text("inbound"), t)).toBe("This message from Dana Rivera can't be brought back.");
    expect(purgeLabel(text("outbound"), t)).toBe("This message to Dana Rivera can't be brought back.");
    expect(purgeLabel(note, t)).toBe("This note about (212) 555-0123 can't be brought back.");
    expect(purgeLabel(conversation, t)).toBe("This conversation with Dana Rivera can't be brought back.");
    const call = { ...base, kind: "voicemail" as const };
    const voicemail = { contact_name: null, contact_phone: null, started_at: base.deleted_at, voicemail_seconds: 9 };
    expect(purgeLabel({ ...call, voicemail }, t)).toBe("This can't be brought back.");
    expect(purgeLabel({ ...call, voicemail: { ...voicemail, contact_name: "Dana Rivera" } }, t)).toBe(
      "This voicemail from Dana Rivera can't be brought back.",
    );
    expect(
      purgeLabel({ ...base, kind: "contact", contact: { contact_name: "Dana Rivera", contact_phone: null } }, t),
    ).toBe("The contact Dana Rivera can't be brought back.");
  });
});
