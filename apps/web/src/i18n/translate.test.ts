import { expect, it } from "vitest";

import { CATALOGS } from "./catalog";
import { makeTranslate } from "./translate";
import type { MessageKey } from "./translate";

it("preserves placeholder text inside inserted titles", () => {
  const names = { when: "{who}", who: "{when}" };

  expect(makeTranslate("en")("trash.deletedByLine", names)).toBe("Deleted {who} by {when}");
  expect(makeTranslate("fr-CA")("trash.deletedByLine", names)).toBe("Supprimé {who} par {when}");
});

it("keeps French quotation marks on the line of the words they hold", () => {
  const t = makeTranslate("fr-CA");

  expect(t("trash.quoted", { text: "Venez « demain »" })).toBe(
    "«\u00A0Venez « demain »\u00A0»",
  );
});

it.each(["en", "fr-CA"] as const)("finds every word in the %s catalogue", (locale) => {
  const t = makeTranslate(locale);
  const lost = Object.entries(CATALOGS[locale]).flatMap(([section, words]) =>
    Object.entries(words)
      .filter(([name, word]) => t(`${section}.${name}` as MessageKey).replaceAll("\u00A0", " ") !== word.replaceAll("\u00A0", " "))
      .map(([name]) => `${section}.${name}`),
  );

  expect(lost).toEqual([]);
});

it("keeps a French quote mark on the line of its word", () => {
  const t = makeTranslate("fr-CA");
  expect(t("shell.louReplyHow", { button: "Lou" })).toBe("Appuyez sur «\u00A0Lou\u00A0».");
});
