import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";

import type * as TS from "typescript";
import { describe, expect, it } from "vitest";

/**
 * What a marketing page makes a phone download before it can hydrate.
 *
 * The app catalogue (every section of `i18n/catalog.ts`, both languages,
 * about 590 KB) reached the mobile home page through three imports: the root
 * error boundaries calling `useT()`, the nav's mobile sheet reading its close
 * label through `useT()`, and the SERVER thread demos importing
 * `formatCallDuration` from `lib/format/call.ts`, which imports
 * `@/i18n/provider`. The third needs no rendering: a server module importing
 * a `"use client"` module makes it a client reference, and Next ships every
 * client reference in the page's server graph. So the rules are on the import
 * graph, not on usage.
 *
 * Walking the static imports (a dynamic `import()` is a separate, later
 * chunk) from every marketing page, in both languages, and the layouts and
 * boundaries that wrap them:
 *
 * 1. No reachable module imports `@/i18n/provider`.
 * 2. No module below a `"use client"` boundary imports the app catalogue or
 *    the home catalogue (the whole home page, both languages).
 * 3. No client module imports zod, or `@/env`, whose schema is zod (#640).
 *    Client code reads `@/public-env` and the small `@loonext/shared/public-site` entry point.
 * 4. Every import of this app's own files resolves, so none is skipped.
 *
 * `instrumentation-client.ts` runs in the browser on every page, so the walk
 * starts there too, as client code.
 *
 * The first frame uses a server-rendered poster. The receiver loads separately.
 *
 * Imports are read with the TypeScript parser: a pattern misses an import
 * list spread over lines with a comment inside the braces.
 */

/**
 * Through `createRequire`: `import ts from "typescript"` sends 8MB of
 * CommonJS through vite's transform (see settings/billing/exit-path.test.ts).
 */
const ts = createRequire(import.meta.url)("typescript") as typeof TS;

const SRC = resolve(import.meta.dirname, "..");
const REPO = resolve(SRC, "..", "..", "..");
const APP = join(SRC, "app");

interface ModuleImports {
  isClient: boolean;
  /** Static value imports and re-exports. `import type` is erased and skipped. */
  values: string[];
  /** `import("…")` specifiers. */
  dynamic: string[];
}

function readImports(source: string, fileName: string): ModuleImports {
  const sf = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    false,
    fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  let isClient = false;
  for (const s of sf.statements) {
    if (!ts.isExpressionStatement(s) || !ts.isStringLiteral(s.expression)) break;
    if (s.expression.text === "use client") isClient = true;
  }
  const values: string[] = [];
  for (const s of sf.statements) {
    if (ts.isImportDeclaration(s)) {
      if (s.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword) continue;
      if (ts.isStringLiteral(s.moduleSpecifier)) values.push(s.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(s) && s.moduleSpecifier && !s.isTypeOnly && ts.isStringLiteral(s.moduleSpecifier)) {
      values.push(s.moduleSpecifier.text);
    }
  }
  const dynamic: string[] = [];
  const visit = (n: TS.Node) => {
    if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [arg] = n.arguments;
      if (arg && ts.isStringLiteralLike(arg)) dynamic.push(arg.text);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return { isClient, values, dynamic };
}

const CODE = /\.(?:tsx?|jsx?|mjs)$/;

/**
 * The file an app-local specifier names, `undefined` for a package, `null`
 * for a local specifier that names nothing. `.js` resolves to `.ts` the way
 * Next's bundler does.
 */
function resolveSpecifier(from: string, spec: string): string | null | undefined {
  let base: string;
  if (spec.startsWith("@/")) base = join(SRC, spec.slice(2));
  else if (spec === "@loonext/shared/public-site") base = join(REPO, "packages/shared/src/public-site");
  else if (spec.startsWith("@root/")) base = join(REPO, spec.slice(6));
  else if (spec.startsWith(".")) base = resolve(dirname(from), spec);
  else return undefined;
  const stem = base.replace(/\.(?:jsx?|mjs)$/, "");
  for (const candidate of [
    base,
    `${stem}.ts`,
    `${stem}.tsx`,
    join(base, "index.ts"),
    join(base, "index.tsx"),
  ]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/** The root layout and boundaries, and every route file under the two marketing groups. */
function marketingEntries(): string[] {
  const out = ["root-document.tsx", "error.tsx", "global-error.tsx", "global-not-found.tsx", "not-found.tsx"].map((f) =>
    join(APP, f),
  );
  const ROUTE_FILE = /^(?:page|layout|error|not-found|loading|template)\.tsx$/;
  const collect = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) collect(full);
      else if (ROUTE_FILE.test(entry)) out.push(full);
    }
  };
  collect(join(APP, "(marketing)"));
  collect(join(APP, "(marketing-fr)"));
  return out;
}

/** Browser code on every page, with no `"use client"` to say so. */
const CLIENT_ENTRIES = [join(SRC, "instrumentation-client.ts")];

const PROVIDER = join(SRC, "i18n", "provider.tsx");
const ENV = join(SRC, "env.ts");
const isZod = (spec: string) => spec === "zod" || spec.startsWith("zod/");
const CLIENT_FORBIDDEN = new Map([
  [join(SRC, "i18n", "catalog.ts"), "the app catalogue (every section, both languages)"],
  [join(SRC, "i18n", "marketing", "home.ts"), "the home catalogue (the whole page, both languages)"],
]);

interface Finding {
  importer: string;
  target: string;
  why: string;
}

function walk(entries: string[], clientEntries: string[] = []): {
  visited: Map<string, boolean>;
  findings: Finding[];
  unresolved: string[];
} {
  // Value: whether the module is reached in client context.
  const visited = new Map<string, boolean>();
  const findings: Finding[] = [];
  const unresolved: string[] = [];
  const queue: [string, boolean][] = [
    ...entries.map((e): [string, boolean] => [e, false]),
    ...clientEntries.map((e): [string, boolean] => [e, true]),
  ];
  while (queue.length > 0) {
    const [file, inherited] = queue.shift()!;
    if (!CODE.test(file)) continue; // a stylesheet, a document, an image
    const imports = readImports(readFileSync(file, "utf8"), file);
    const isClient = inherited || imports.isClient;
    const seen = visited.get(file);
    // Revisit only when a module is first reached as client code.
    if (seen === true || (seen === false && !isClient)) continue;
    visited.set(file, isClient);
    for (const spec of imports.values) {
      if (isClient && spec === "@loonext/shared") {
        findings.push({
          importer: file,
          target: spec,
          why: "the package root includes app settings and validation. Use @loonext/shared/public-site",
        });
        continue;
      }
      if (isClient && isZod(spec)) {
        findings.push({ importer: file, target: spec, why: "client code imports zod" });
        continue;
      }
      const target = resolveSpecifier(file, spec);
      if (target === undefined) continue; // a package; not this app's graph
      if (target === null) {
        unresolved.push(`${rel(file)} -> ${spec}`);
        continue;
      }
      if (target === PROVIDER) {
        findings.push({
          importer: file,
          target,
          why: isClient
            ? "a client module importing the provider ships the whole app catalogue"
            : "a server module importing the provider makes it a client reference, " +
              "and Next ships every client reference with the page",
        });
        continue;
      }
      if (isClient && target === ENV) {
        findings.push({
          importer: file,
          target,
          why: "client code imports the zod schema (about 33 KB); read @/public-env",
        });
        continue;
      }
      const forbidden = CLIENT_FORBIDDEN.get(target);
      if (isClient && forbidden) {
        findings.push({ importer: file, target, why: `client code imports ${forbidden}` });
        continue;
      }
      queue.push([target, isClient]);
    }
  }
  return { visited, findings, unresolved };
}

function rel(f: string): string {
  if (!f.startsWith(SRC)) return f; // a package name
  return relative(SRC, f).replaceAll('\\', "/");
}

describe("the import reader the walk depends on", () => {
  it("reads an import list spread over lines with comments inside the braces", () => {
    const { values } = readImports(
      'import {\n  formatCallDuration, // talk time\n  other, /* and this */\n} from "@/lib/format/call";\n',
      "x.tsx",
    );
    expect(values).toEqual(["@/lib/format/call"]);
  });

  it("skips type-only imports and re-exports, and imports quoted in comments", () => {
    const { values } = readImports(
      [
        'import type { A } from "@/a";',
        'export type { B } from "@/b";',
        '// import { c } from "@/c";',
        '/** import { d } from "@/d"; */',
        'export { e } from "@/e";',
        'import "@/f";',
      ].join("\n"),
      "x.ts",
    );
    expect(values).toEqual(["@/e", "@/f"]);
  });

  it("keeps a dynamic import out of the static list", () => {
    const parsed = readImports('const m = () => import("./later");\n', "x.tsx");
    expect(parsed.values).toEqual([]);
    expect(parsed.dynamic).toEqual(["./later"]);
  });

  it("finds a client directive below a comment", () => {
    expect(readImports('/* why */\n"use client";\nexport {};\n', "x.tsx").isClient).toBe(true);
    expect(readImports('export const a = "use client";\n', "x.ts").isClient).toBe(false);
  });
});

describe("the marketing pages' first load", () => {
  const entries = marketingEntries();
  const { visited, findings, unresolved } = walk(entries, CLIENT_ENTRIES);
  const reached = [...visited.keys()].map(rel);
  const clientModules = [...visited].filter(([, c]) => c).map(([f]) => rel(f));

  it("walked every marketing page through the client boundary, so a pass means something", () => {
    console.info(
      `marketing-first-load: walked ${visited.size} modules from ${entries.length} entries, ` +
        `${clientModules.length} of them client code`,
    );
    expect(entries.length).toBeGreaterThan(60);
    for (const page of [
      "app/(marketing)/page.tsx",
      "app/(marketing)/pricing/page.tsx",
      "app/(marketing)/for/plumbers/page.tsx",
      "app/(marketing-fr)/fr/page.tsx",
      "app/(marketing-fr)/fr/tarifs/page.tsx",
      "app/(marketing-fr)/fr/plombiers/page.tsx",
    ]) {
      expect(entries.map(rel), `${page} is not among the walk's entries`).toContain(page);
    }
    expect(visited.size).toBeGreaterThan(100);
    for (const must of [
      "components/marketing/hero/hero.tsx",
      "components/marketing/home/inbox-example.tsx",
      "components/marketing/nav.tsx",
      "components/marketing/thread-demo/thread-primitives.tsx",
      "components/marketing/trades/trade-thread.tsx",
    ]) {
      expect(reached, `the walk never reached ${must}, so it is not testing the page`).toContain(
        must,
      );
    }
    expect(clientModules).toContain("components/marketing/home/inbox-example.tsx");
    expect(clientModules).toContain("components/marketing/hero/exchange.tsx");
    expect(clientModules).toContain(join(REPO, "packages/shared/src/public-site.ts"));
    for (const must of [
      "instrumentation-client.ts",
      "lib/observability/errors.ts",
      "lib/analytics/posthog.ts",
      "components/marketing/consent/consent-banner.tsx",
      "components/marketing/gtm-boot.tsx",
      "app/error.tsx",
    ]) {
      expect(clientModules, `the walk never reached ${must} as client code`).toContain(must);
    }
  });

  it("detects shared app code if a server price helper crosses into the browser", () => {
    const helper = join(SRC, "lib/marketing/headline-price.ts");
    expect(walk([], [helper]).findings).toContainEqual(
      expect.objectContaining({ importer: helper, target: "@loonext/shared" }),
    );
  });

  it("would report a client import of zod or of the env schema", () => {
    // The rule below passes on an empty list, so prove it can fail.
    const { findings: probe } = walk([], [join(SRC, "lib", "supabase", "browser.ts")]);
    expect(probe.map((f) => `${rel(f.importer)} -> ${rel(f.target)}`)).toContain(
      "lib/supabase/browser.ts -> env.ts",
    );
  });

  it("resolves every import of this app's own files", () => {
    expect(
      unresolved,
      "The walk could not find these files, so it could not check what they " +
        "import. Teach resolveSpecifier the form, or fix the import.",
    ).toEqual([]);
  });

  it("ships neither the i18n provider, a two-language catalogue nor zod", () => {
    expect(
      findings.map((f) => `${rel(f.importer)} -> ${rel(f.target)}: ${f.why}`),
      "These put the app catalogue (about 590 KB, both languages) or a whole " +
        "page's copy in both languages on a marketing page's first load. Import " +
        "the one module you need instead (e.g. lib/format/call-duration.ts, " +
        "components/ui/sheet-base.tsx, app/boundary-copy.ts, the thread demo's " +
        "DemoStatusPill), or pass the words down from a server component.",
    ).toEqual([]);
  });

  it("keeps the opening, headlines and two-language copy on the server and p5 out of the browser", () => {
    expect(clientModules).not.toContain("components/marketing/hero/hero.tsx");
    expect(clientModules).not.toContain("components/marketing/hero/handsets.tsx");
    expect(clientModules).not.toContain("i18n/marketing/inbox-example.ts");
    expect(clientModules).not.toContain("components/marketing/hero/receiver.ts");
    expect(clientModules).toContain("components/marketing/hero/motion.ts");
    for (const file of visited.keys()) {
      if (!CODE.test(file)) continue;
      const { values, dynamic } = readImports(readFileSync(file, "utf8"), file);
      expect([...values, ...dynamic].filter((name) => /^p5(?:$|\/)/.test(name)), rel(file)).toEqual([]);
    }
  });
});
