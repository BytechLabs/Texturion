import { mergeText } from "@loonext/shared";

import { ApiError } from "../../http/errors";

/**
 * What to save when a person wrote `mine` over a text that began as `was` and may have been
 * changed by a colleague since. An app that doesn't send `was` saves its own words alone.
 */
export function writtenTogether({ was, mine, saved, max }: {
  was: string | null | undefined;
  mine: string;
  saved: string | null;
  max: number;
}): string {
  if (was === undefined) return mine;
  const text = mergeText(was ?? "", mine, saved ?? "");
  if (text.length > max && text !== mine) {
    throw new ApiError(
      "validation_failed",
      "A colleague wrote here too, and together it's too long. Shorten what you wrote.",
      { key: "apiRefusals.tooLongTogether" },
    );
  }
  return text;
}
