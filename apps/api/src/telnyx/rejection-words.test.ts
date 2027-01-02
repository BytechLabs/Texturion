import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

import { REJECTION_WORDS } from "./rejection-words";

const pages = readFileSync(join(import.meta.dirname, "../../../../apps/web/src/i18n/sections/domain.ts"), "utf8");
const french = pages.indexOf("export const domainFr");

it.each([
  ["en", pages.slice(0, french)],
  ["fr-CA", pages.slice(french)],
] as const)("an email says what the page says (%s)", (locale, page) => {
  for (const [key, sentence] of Object.entries(REJECTION_WORDS[locale])) {
    expect(page).toContain(`${key.replace("domain.", "")}: ${JSON.stringify(sentence)}`);
  }
});
