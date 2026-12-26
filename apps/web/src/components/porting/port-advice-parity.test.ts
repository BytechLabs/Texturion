/**
 * Once a transfer has its date, every client says the same two things in the same
 * words: keep the old service, and texts can be a day behind. Cancelling early can lose
 * a business its number, so a client that drops or rewords that line is a real loss. Each phone
 * compares the statuses it is shown for with the shared list in a test of its own.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { PORT_DATED_ADVICE } from "@loonext/shared";
import { describe, expect, it } from "vitest";

import { EN, FR_CA } from "@/i18n/catalog";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..", "..");
const read = (path: string) =>
  readFileSync(join(REPO_ROOT, path), "utf8").replaceAll(/\s+/g, " ");

const ANDROID = "apps/android/app/src/main/kotlin/com/loonext/android/";
const IOS = "apps/ios/Loonext/";

const PHONES = [
  {
    catalogue: `${ANDROID}core/i18n/SettingsMoreStrings.kt`,
    screen: `${ANDROID}features/settings/PortCards.kt`,
  },
  {
    catalogue: `${IOS}Core/I18n/SettingsMoreStrings.swift`,
    screen: `${IOS}Features/Settings/PortCards.swift`,
  },
];

describe("the advice before a number moves is the same on every client", () => {
  it.each(PHONES)("$screen", ({ catalogue, screen }) => {
    const words = read(catalogue);
    const source = read(screen);
    let last = -1;
    for (const key of PORT_DATED_ADVICE) {
      const name = key.split(".")[1] as "cutoverKeepOld" | "cutoverTextsTrail";
      expect(words).toContain(EN.settingsMore[name]);
      expect(words).toContain(FR_CA.settingsMore[name]);
      const at = source.indexOf(key);
      expect(at, `${key} is missing or out of order`).toBeGreaterThan(last);
      last = at;
    }
  });
});
