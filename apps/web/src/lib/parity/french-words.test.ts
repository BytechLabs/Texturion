/** One French word for one thing, on the website, Android and iPhone. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const REPO = join(process.cwd(), "..", "..");
const CATALOGUES = [
  "apps/web/src/i18n/sections",
  "apps/android/app/src/main/kotlin/com/loonext/android/core/i18n",
  "apps/ios/Loonext/Core/I18n",
];
/** Search answers to the other words too, so somebody who types one still finds the page. */
const SEARCH = "SettingsSearchIndex";

/** The word that lost, and the one every client uses. "Courriels indésirables" is a mail app's folder. */
const RETIRED: [RegExp, string][] = [
  [/(?<!courriels )indésirable/i, "pourriel"],
  [/(?:pas|ressemble à) du pourriel|non pourriel/i, "un pourriel"],
  [/propriétaire suppléant/i, "propriétaire de relève"],
  [/codes? de secours/i, "code de récupération"],
  [/rattrap|récapitulatif|résumez-moi/i, "résumé, and « Faites-moi un résumé » on the button"],
  [/\b(?:affecter(?: à|")|affectée?s?|affectations?)|attribuée?s? à \{|attribuer à \{|l'attribution/i, "assigner"],
];

describe.each(RETIRED)("%s", (retired, chosen) => {
  it.each(CATALOGUES)(`is "${chosen}" in %s`, (folder) => {
    const lines = readdirSync(join(REPO, folder))
      .filter((file) => /\.(?:ts|kt|swift)$/.test(file) && !file.includes(".test.") && !file.includes(SEARCH))
      .flatMap((file) =>
        readFileSync(join(REPO, folder, file), "utf8")
          .split("\n")
          .map((text, index) => ({ text, at: `${file}:${index + 1}` })),
      );
    expect(lines.length).toBeGreaterThan(0);
    expect(
      lines.filter(({ text }) => retired.test(text)).map(({ text, at }) => `${at} ${text.trim()}`),
    ).toEqual([]);
  });
});
