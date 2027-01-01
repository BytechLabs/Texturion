import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * A page renders on the SERVER, and this server is not a filesystem.
 *
 * ## What happened
 *
 * Three legal pages — the accessibility statement, the DPA and the
 * vulnerability-disclosure policy — were generated from markdown with
 * `readFileSync(join(process.cwd(), "..", "..", "docs", …))`. That is correct
 * in `next dev`, correct in `next build`, and **fatal in production**: the
 * deployed Worker carries no repo and reports `process.cwd()` as `/`, so the
 * path resolved to `/docs/ACCESSIBILITY.md` and the render threw. Each page
 * answered **HTTP 500 from the day it shipped** — including the published
 * accessibility conformance statement, which exists to be handed to a buyer.
 *
 * Nothing caught it. Every gate this repo runs is a build or a Node test, and
 * `fs` works in both. The page prerendered locally, the HTML appeared in
 * `.next`, `next build` was green, and the route was still 500 on the wire.
 *
 * ## Why the rule is "no fs at all" rather than "no bad paths"
 *
 * A correct-looking path is exactly what shipped. `process.cwd()` was a
 * reasonable guess that happens to differ between the two machines this code
 * runs on, and no amount of care about the path fixes the category: the
 * request-time environment has no repo in it. So the check is on the IMPORT,
 * which is mechanical and has no judgement in it.
 *
 * Read the document with an `import` instead — `next.config.ts` turns a `.md`
 * import into its text at build time, so it travels inside the bundle. See
 * `src/markdown.d.ts`.
 *
 * ## Scope
 *
 * All of `src`, because a page is also what it imports: the homepage's share
 * card read its picture from `src/lib` and answered 500 while `src/app` was
 * clean. Tests read files legitimately and are excluded by extension, and the
 * helpers only tests use are named below.
 */

const APP = join(import.meta.dirname);
const SRC = join(APP, "..");

/** Read source files for tests. No page imports them. */
const TEST_HELPERS = [
  "components/contacts/parity-source.ts",
  "lib/parity/client-catalogue.ts",
  "test/source-tree.ts",
];

/** `node:fs`, bare `fs`, and the promises flavours of each. */
const FS_IMPORT =
  /\bfrom\s+["'](?:node:)?fs(?:\/promises)?["']|\brequire\(\s*["'](?:node:)?fs(?:\/promises)?["']\s*\)|\bimport\(\s*["'](?:node:)?fs(?:\/promises)?["']\s*\)/;

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      walk(full, out);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry)) continue;
    // A test beside a page is not the request path.
    if (/\.test\.tsx?$/.test(entry)) continue;
    out.push(full);
  }
  return out;
}

describe("no page reads the filesystem while rendering", () => {
  const files = walk(SRC).filter(
    (f) => !TEST_HELPERS.some((helper) => f.replaceAll("\\", "/").endsWith(helper)),
  );

  it("walked the source tree, so a passing run means something", () => {
    // The failure mode of every tree-derived check: a path that resolves to
    // nothing makes each assertion below vacuously true. This repo has shipped
    // one of those.
    expect(files.length).toBeGreaterThan(50);
    expect(
      files.some((f) => f.includes("legal")),
      "the walk never reached the legal pages, which are what this is about",
    ).toBe(true);
  });

  it("imports no fs module anywhere under src", () => {
    const offenders = files.filter((f) => FS_IMPORT.test(readFileSync(f, "utf8")));
    expect(
      offenders.map((f) => f.slice(f.indexOf("src"))),
      "These render on a Worker with no repo on disk and process.cwd() === '/'. " +
        "Reading a file here is a 500 that every local gate reports as green — " +
        "it is how the accessibility statement, the DPA and the vulnerability " +
        "policy were all 500 in production from the day they shipped. Import " +
        "the document instead; .md and .bin imports are inlined at build time.",
    ).toEqual([]);
  });

  it("the three pages that caused this read their document by import", () => {
    // Named individually, because "no fs" would also pass if somebody deleted
    // the pages. What has to stay true is that they still publish the document.
    const pages: [string, string][] = [
      ["legal/accessibility/page.tsx", "@root/docs/ACCESSIBILITY.md"],
      ["legal/dpa/page.tsx", "@root/docs/DPA.md"],
      ["legal/vulnerability-disclosure/page.tsx", "@root/SECURITY.md"],
    ];
    for (const [rel, spec] of pages) {
      const path = files.find((f) => f.replaceAll('\\', "/").endsWith(rel));
      expect(Boolean(path), `${rel} is gone`).toBe(true);
      expect(
        readFileSync(path!, "utf8"),
        `${rel} no longer imports ${spec}`,
      ).toContain(spec);
    }
  });
});

/**
 * The escape route out of `fs` has to exist in BOTH bundlers.
 *
 * The guard above bans `fs` under `src`, and the alternative it points at —
 * `import statement from "@root/docs/ACCESSIBILITY.md"` — is not a language
 * feature. It works because `next.config.ts` teaches the bundler what a `.md`
 * module is. Take that rule away and the import does not fall back to anything;
 * the build fails, or worse, a future bundler quietly treats it as unknown.
 *
 * Production builds with **Turbopack**, and Turbopack does not read the
 * `webpack` key at all; the webpack rule stays for the `--webpack` rollback.
 * Remove the Turbopack rule and the build reproduces it precisely:
 *
 *     Turbopack build failed with 3 errors:
 *     ./SECURITY.md            Unknown module type
 *     ./docs/ACCESSIBILITY.md  Unknown module type
 *     ./docs/DPA.md            Unknown module type
 *
 * Three documents, which is all three legal pages — the same three that
 * answered 500 in production for their whole life. Losing either rule puts
 * them straight back on the bundler that rule served.
 *
 * So the rule is declared twice, once per bundler, and this is what keeps the
 * pair together: a repo where one of them is edited and the other forgotten is
 * a repo one dependency bump away from the original bug.
 */
describe("both bundlers know what a .md module is", () => {
  const config = readFileSync(join(APP, "..", "..", "next.config.ts"), "utf8");

  it("webpack turns .md into its text", () => {
    expect(
      config,
      "the webpack .md rule is gone; the legal pages' imports have nothing to " +
        "resolve them and the --webpack rollback build is the one that breaks",
    ).toContain('type: "asset/source"');
  });

  it("turbopack turns .md into its text", () => {
    expect(
      config.includes("turbopack:") && config.includes('"*.md"'),
      "next.config.ts declares a .md rule for webpack only. That is the state " +
        "this repo was in before the Turbopack rule was added, and it means " +
        "the production build returns /legal/accessibility, /legal/dpa and " +
        "/legal/vulnerability-disclosure to the 500s they used to serve.",
    ).toBe(true);
  });

  it("both know what a .bin picture or font is", () => {
    expect(config, "the webpack .bin rule is gone").toContain(String.raw`test: /\.bin$/`);
    expect(config, "the turbopack .bin rule is gone").toContain('"*.bin"');
  });

  it("every loader those rules name actually resolves", () => {
    // A rule naming something that is not there is a rule that fails the first
    // time it runs, on the upgrade, when attention is elsewhere.
    const pkg = JSON.parse(
      readFileSync(join(APP, "..", "..", "package.json"), "utf8"),
    ) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
    const declared = { ...pkg.dependencies, ...pkg.devDependencies };

    // Derived from the config rather than listed here, so the check covers
    // whatever the rules actually name. A hardcoded list would keep passing
    // after somebody swapped the loader for a different one.
    const named = new Set<string>();
    let from = 0;
    for (;;) {
      const at = config.indexOf("loaders: [", from);
      if (at === -1) break;
      const close = config.indexOf("]", at);
      for (const piece of config.slice(at + 10, close).split('"').filter((_, i) => i % 2 === 1)) {
        named.add(piece);
      }
      from = close;
    }

    expect(named.size, "no turbopack loader names were found to check").toBeGreaterThan(0);
    for (const loader of named) {
      const found = loader.startsWith(".")
        ? existsSync(join(APP, "..", "..", loader))
        : Object.hasOwn(declared, loader);
      expect(found, `next.config.ts names a missing loader: ${loader}`).toBe(true);
    }
  });
});
