import { expect, it } from "vitest";

import type { ScheduledMessage } from "./scheduled-messages";
import { scheduledMediaLabel } from "./scheduled-messages";

const ROW = { media: undefined } as Partial<ScheduledMessage> as ScheduledMessage;

it("says what goes with a waiting text", () => {
  expect(scheduledMediaLabel(ROW)).toBeNull();
  const photo = { content_type: "image/jpeg", size_bytes: 1 };
  expect(scheduledMediaLabel({ ...ROW, media: [photo, photo] })).toBe("2 photos");
});
