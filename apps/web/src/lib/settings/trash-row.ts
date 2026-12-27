import { formatCallDuration } from "@/lib/format/call";
import { formatPhone } from "@/lib/format/phone";
import type { Translate } from "@/i18n/translate";
import type { TrashRow } from "@/lib/api/trash";

/**
 * #691 — the words and the arithmetic of one Trash row, kept out of the
 * component so the two facts people act on (what is it, how long is left) are
 * tested rather than eyeballed.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whole days until the purge, rounded up, and 0 when less than a day remains:
 * "1 day left" must never mean "gone in an hour".
 */
export function daysLeft(purgeAfter: string, now: Date = new Date()): number {
  const remaining = new Date(purgeAfter).getTime() - now.getTime();
  if (!Number.isFinite(remaining) || remaining < DAY_MS) return 0;
  return Math.ceil(remaining / DAY_MS);
}

export function daysLeftLabel(
  purgeAfter: string,
  t: Translate,
  now: Date = new Date(),
): string {
  const days = daysLeft(purgeAfter, now);
  if (days === 0) return t("trash.daysLeftToday");
  if (days === 1) return t("trash.daysLeftOne");
  return t("trash.daysLeftMany", { count: days });
}

export function kindLabel(row: TrashRow, t: Translate): string {
  switch (row.kind) {
    case "contact": {
      return t("trash.kindContact");
    }
    case "conversation": {
      return t("trash.kindConversation");
    }
    case "message": {
      return row.message.direction === "note"
        ? t("trash.kindNote")
        : t("trash.kindMessage");
    }
    case "call": {
      return t("trash.kindCall");
    }
    case "voicemail": {
      return t("trash.kindVoicemail");
    }
    case "file": {
      return t(isPhoto(row) ? "trash.kindPhoto" : "trash.kindFile");
    }
    case "task": {
      return t("trash.kindTask");
    }
  }
}

export function isPhoto(row: TrashRow): boolean {
  return row.kind === "file" && (row.file.content_type?.startsWith("image/") ?? false);
}

export function detailsOf(row: TrashRow) {
  switch (row.kind) {
    case "contact": {
      return row.contact;
    }
    case "conversation": {
      return row.conversation;
    }
    case "message": {
      return row.message;
    }
    case "call": {
      return row.call;
    }
    case "voicemail": {
      return row.voicemail;
    }
    case "file": {
      return row.file;
    }
    case "task": {
      return row.task;
    }
  }
}

/** The customer's name, or their number when there is no name. */
function customerLabel(row: TrashRow): string | null {
  const { contact_name, contact_phone } = detailsOf(row);
  return contact_name?.trim() || (contact_phone ? formatPhone(contact_phone) : null);
}

function fileName(row: TrashRow): string | null {
  return (row.kind === "file" && row.file.file_name?.trim()) || null;
}

/** Whose it is. A task, and a file on a task without a customer, goes by its own name. */
export function whoLabel(row: TrashRow, t: Translate): string {
  if (row.kind === "task") return row.task.title;
  return (
    customerLabel(row) ??
    fileName(row) ??
    (row.kind === "file" ? kindLabel(row, t) : t("trash.unknownContact"))
  );
}

/** The one sentence before something is erased for good. */
export function purgeLabel(row: TrashRow, t: Translate): string {
  if (row.kind === "task") return t("trash.purgeTask", { title: row.task.title });
  if (isPhoto(row)) return t("trash.purgePhoto");
  const name = fileName(row);
  if (name) return t("trash.purgeFile", { name });
  const who = customerLabel(row);
  if (!who || row.kind === "file") return t("trash.purgeUnnamed");
  switch (row.kind) {
    case "contact": {
      return t("trash.purgeContact", { who });
    }
    case "conversation": {
      return t("trash.purgeConversation", { who });
    }
    case "message": {
      const { direction } = row.message;
      if (direction === "note") return t("trash.purgeNote", { who });
      return t(direction === "outbound" ? "trash.purgeMessageTo" : "trash.purgeMessageFrom", { who });
    }
    case "call": {
      return t("trash.purgeCall", { who });
    }
    case "voicemail": {
      return t("trash.purgeVoicemail", { who });
    }
  }
}

/** The deleted text or note itself, or null when there are no words to show. */
export function wordsOf(row: TrashRow): string | null {
  return (row.kind === "message" && row.message.snippet?.trim()) || null;
}

/** The second line: what is inside, in a few words. A text is quoted, or a short one reads as a label. */
export function detailLabel(row: TrashRow, t: Translate): string {
  switch (row.kind) {
    case "contact": {
      return row.contact.contact_name && row.contact.contact_phone
        ? formatPhone(row.contact.contact_phone)
        : "";
    }
    case "conversation": {
      const count = row.conversation.message_count;
      return count === 1
        ? t("trash.messageCountOne", { count })
        : t("trash.messageCountMany", { count });
    }
    case "message": {
      const text = wordsOf(row);
      return text ? t("trash.quoted", { text }) : t("trash.noSnippet");
    }
    case "call": {
      const { outcome, has_voicemail } = row.call;
      const base =
        outcome === "missed"
          ? t("trash.callOutcomeMissed")
          : (outcome === "voicemail"
            ? t("trash.callOutcomeVoicemail")
            : t("trash.callOutcomeAnswered"));
      return has_voicemail && outcome !== "voicemail"
        ? `${base}. ${t("trash.callWithVoicemail")}`
        : base;
    }
    case "voicemail": {
      return row.voicemail.voicemail_seconds
        ? t("trash.voicemailLength", { duration: formatCallDuration(row.voicemail.voicemail_seconds, t) })
        : t("trash.kindVoicemail");
    }
    case "file": {
      // Under the customer: what it is, by name only when the name says more than "Photo".
      if (customerLabel(row)) return (!isPhoto(row) && fileName(row)) || kindLabel(row, t);
      return isPhoto(row) && fileName(row) ? kindLabel(row, t) : "";
    }
    case "task": {
      return customerLabel(row) ?? "";
    }
  }
}
