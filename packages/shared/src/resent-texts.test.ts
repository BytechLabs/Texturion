import { describe, expect, it } from "vitest";

import cases from "../vectors/resent-texts.json";
import { resentTexts } from "./resent-texts";
import type { SentText } from "./resent-texts";

describe("a text that didn't go and was sent again", () => {
  it.each(cases as unknown as { name: string; messages: SentText[]; resent: Record<string, string> }[])(
    "$name",
    ({ messages, resent }) => {
      expect(Object.fromEntries(resentTexts(messages))).toEqual(resent);
    },
  );
});
