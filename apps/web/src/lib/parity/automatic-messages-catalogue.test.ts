/**
 * The phones start their message boxes from their own copy of each default, and
 * the server sends another. An owner reading one while the customer gets the
 * other is what this stops.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { copyFor, LOCALES } from "@loonext/shared";
import { describe, expect, it } from "vitest";

import { joinWrappedLiterals } from "./client-catalogue";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..", "..");

const CLIENTS = [
  {
    client: "Android",
    paths: ["apps/android/app/src/main/kotlin/com/loonext/android/core/i18n/SettingsStrings.kt"],
    separator: " to",
  },
  {
    client: "iOS",
    paths: [
      "apps/ios/Loonext/Core/I18n/SettingsStrings.swift",
      "apps/ios/Loonext/Core/I18n/SettingsMoreStrings.swift",
    ],
    separator: ":",
  },
];

describe.each(CLIENTS)("automatic messages on $client", ({ paths, separator }) => {
  const source = paths
    .map((path) => joinWrappedLiterals(readFileSync(join(REPO_ROOT, path), "utf8")))
    .join("\n")
    .replaceAll(/\s+/g, " ");

  it.each(LOCALES)("holds the words the server sends in %s", (locale) => {
    const copy = copyFor(locale);
    const defaults = {
      textBackDefault: copy.missedCallTextBack,
      awayDefault: copy.awayReply,
      emergencyDefault: copy.emergencyAck,
      emergencySafetyLine: copy.emergencySafetyLine,
      ratingAskDefault: copy.ratingAsk,
    };
    const different = Object.entries(defaults)
      .filter(([key, text]) => !source.includes(`"settings.${key}"${separator} "${text}"`))
      .map(([key]) => key);
    expect(different).toEqual([]);
  });
});
