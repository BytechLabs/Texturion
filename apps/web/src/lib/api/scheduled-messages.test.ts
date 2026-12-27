import { expect, it } from "vitest";

import { makeTranslate } from "@/i18n/translate";

import type { ScheduledMessage } from "./scheduled-messages";
import { scheduledMediaLabel } from "./scheduled-messages";

const en = makeTranslate("en");
const ROW = { media: undefined } as Partial<ScheduledMessage> as ScheduledMessage;

it("says what goes with a waiting text", () => {
  expect(scheduledMediaLabel(ROW, en)).toBeNull();
  const photo = { content_type: "image/jpeg", size_bytes: 1 };
  expect(scheduledMediaLabel({ ...ROW, media: [photo, photo] }, en)).toBe("2 photos");
});
