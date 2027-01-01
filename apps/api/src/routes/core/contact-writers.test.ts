import { relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { productionSources, sourceText, stripComments } from "../../test/source-tree";

const SERVER = fileURLToPath(new URL("../../", import.meta.url));

/**
 * D329. A change to a customer that names nobody is recorded as nobody's, so
 * code that knows who is asking has to say so. This finds every place in the
 * server that writes the table, so a new one is asked the same question. The
 * database functions are asked in a_change_names_who_made_it.test.sql.
 */
const NAMES_WHO = {
  add: /\b(?:created_by_user_id|created_by_app_connection_id): /,
  change: /\b(?:updated_by_user_id|deleted_by_user_id|updated_by_app_connection_id): /,
};

/** What Loonext keeps for itself, or a write whose rows say it, each with where to look. */
const SAYS_SO_ELSEWHERE: Record<string, string> = {
  "routes/compose.ts: update({ first_identification_sent_at": "Loonext's own note that it introduced the business once",
  "routes/contacts.ts: upsert(rows,": "the rows of a file, whose type ImportedContact holds who",
  "routes/contacts.ts: update(patch)": "built above it with updated_by_user_id",
};

/** From `(` to the one that closes it. */
function call(source: string, open: number): string {
  let depth = 0;
  for (let at = open; at < source.length; at += 1) {
    if (source[at] === "(") depth += 1;
    if (source[at] === ")" && (depth -= 1) === 0) return source.slice(open, at + 1);
  }
  throw new Error("a call that never closes");
}

/** `routes/file.ts: update({ column: …`, on one line. */
const writes = productionSources(SERVER).flatMap((file) => {
  const source = stripComments(sourceText(file));
  return [...source.matchAll(/\.from\(["'`]contacts["'`]\)\s*\.(insert|upsert|update)\(/g)].map((found) => {
    const written = call(source, found.index + found[0].length - 1).replaceAll(/\s+/g, " ").replaceAll("( ", "(");
    return `${relative(SERVER, file).replaceAll("\\", "/")}: ${found[1]}${written}`;
  });
});

describe("who changed a customer (D329)", () => {
  it("is said by every write of the server, or there is a reason why not", () => {
    expect(writes.length).toBeGreaterThanOrEqual(15);
    const known = Object.keys(SAYS_SO_ELSEWHERE);
    expect(
      writes.filter((write) => {
        const kind = write.includes(": update(") ? NAMES_WHO.change : NAMES_WHO.add;
        return !kind.test(write) && !known.some((start) => write.startsWith(start));
      }),
    ).toEqual([]);
  });

  it("keeps no reason for a write that is gone", () => {
    expect(
      Object.keys(SAYS_SO_ELSEWHERE).filter((start) => !writes.some((write) => write.startsWith(start))),
    ).toEqual([]);
  });
});
