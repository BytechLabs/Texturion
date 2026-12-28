import { globSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { isOffered } from "./providers";
import type { PROVIDERS } from "./providers";

const APPS = resolve(import.meta.dirname, "../../..");

/** The first group of every match in an app's code. */
function found(app: string, pattern: RegExp): string[] {
  const files = globSync(`${app}/**/*.{ts,tsx,kt,swift}`, { cwd: APPS }).filter((file) => !/\.test\.tsx?$/.test(file));
  return files.flatMap((file) =>
    Array.from(readFileSync(join(APPS, file), "utf8").matchAll(pattern), ([, name]) => name),
  );
}

/** What each app sends when one of its sign-in buttons is pressed. */
const BUTTONS = {
  "the website": [found("web/src/components/auth", /signIn\("(\w+)"\)/g), "authorize"],
  "the Android app": [found("android/app/src/main/kotlin/com/loonext/android/features/auth", /provider = "(\w+)"/g), "authorize"],
  "the iPhone app, in a browser": [found("ios/Loonext/Features/Auth", /name: "provider", value: "(\w+)"/g), "authorize"],
  "the iPhone app, with a token": [found("ios/Loonext/Core", /provider: "(\w+)",\s+idToken:/g), "id_token"],
} as const satisfies Record<string, readonly [string[], keyof typeof PROVIDERS]>;

describe("signing in with somebody else's account", () => {
  // Apple's button stood in the iPhone app while the server knew only Google.
  it.each(Object.entries(BUTTONS))("answers every button on %s", (_app, [providers, way]) => {
    expect(providers).not.toEqual([]);
    for (const provider of providers) expect(isOffered(way, provider), provider).toBe(true);
  });

  it("answers nothing else", () => {
    expect(isOffered("authorize", "apple")).toBe(false);
    expect(isOffered("id_token", "google")).toBe(false);
    expect(isOffered("id_token", undefined)).toBe(false);
  });
});
