import { expect, it } from "vitest";

import { CATALOGS } from "./catalog";
import { makeTranslate } from "./translate";
import type { MessageKey } from "./translate";

it("preserves placeholder text inside inserted titles", () => {
  const names = { when: "{who}", who: "{when}" };

  expect(makeTranslate("en")("trash.deletedByLine", names)).toBe("Deleted {who} by {when}");
  expect(makeTranslate("fr-CA")("trash.deletedByLine", names)).toBe("Supprimé {who} par {when}");
});

it.each(["en", "fr-CA"] as const)("finds every word in the %s catalogue", (locale) => {
  const t = makeTranslate(locale);
  const lost = Object.entries(CATALOGS[locale]).flatMap(([section, words]) =>
    Object.entries(words)
      .filter(([name, word]) => t(`${section}.${name}` as MessageKey) !== word)
      .map(([name]) => `${section}.${name}`),
  );

  expect(lost).toEqual([]);
});
