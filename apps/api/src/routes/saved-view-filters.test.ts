/**
 * #519 — a filter the saved-view allow-list has not been told about is dropped
 * in silence.
 *
 * `sanitizeFilters` keeps only the keys `FILTERS[surface]` names, and dropping
 * rather than throwing is the right design: a view saved last year must still
 * open after a schema change. The cost is that the allow-list going stale has
 * no symptom. Somebody arranges the inbox by a new filter, saves it as a view,
 * and the view reopens as the UNFILTERED list — no error, no empty state, just
 * every conversation where they expected a few.
 *
 * The `awaiting` key carries a comment saying exactly this, written when it
 * happened (#508). A comment is not a check: the next filter will be added by
 * somebody who has not read it.
 *
 * WHAT THIS COMPARES. The list endpoints are the definition of "a filter this
 * surface has" — they are what the clients call, and a saved view is a stored
 * call to one. So the roster is read out of the route source rather than
 * restated here, because a second hand-written list is the same failure again.
 */
import { join } from "node:path";

import { savedViewFilterKeys } from "@loonext/shared";
import { describe, expect, it } from "vitest";

import { sourceText, stripComments } from "../test/source-tree";

const ROUTES = join(import.meta.dirname);

function queryKeys(file: string): Set<string> {
  const source = stripComments(sourceText(join(ROUTES, file)));
  const keys = new Set(
    [...source.matchAll(/c\.req\.query\(\s*"([^"]+)"/g)].map((m) => m[1]),
  );
  if (file === "tasks.ts") {
    const parser = /^function parseTaskListQuery\b[\s\S]*?^}/m.exec(source)?.[0] ?? "";
    for (const [, key] of parser.matchAll(/\bquery\.(\w+)/g)) keys.add(key);
  }
  return keys;
}

/**
 * Query parameters that are not FILTERS, and so are correctly absent from a
 * saved view. Each says why, because "it is not a filter" is a judgement.
 */
// `limit` and `view_id` are deliberately absent: neither is read through
// `c.req.query`, so exempting them would be dead weight covering a name
// nothing uses. The staleness check below is what said so.
const NOT_A_FILTER: Record<string, string> = {
  cursor: "a position in one result set — meaningless in a stored view",
  q: "a question asked once. A saved search is a different feature from a " +
    "saved view, and storing the text would make the view answer a question " +
    "nobody is asking any more",
  t9: "a hint about how to read the digits in `q`, so it goes with `q`",
  due_on_before: "the civil-day companion to the saved due_before range bound",
  due_on_after: "the civil-day companion to the saved due_after range bound",
  schedule_before: "the end of the visible calendar or map window",
  schedule_after: "the start of the visible calendar or map window",
  include_count: "asks for the number of matches alongside a page",
  calendar_undated: "counts matching tasks that cannot appear on the calendar",
  lang: "the language of an exported list's headings",
  textable: "limits the share picker to conversations the member can text",
  ids: "the specific rows a badge request is about",
  conversation_id:
    "scopes the task list to one thread, which is how the thread screen " +
    "embeds it — not a lens somebody chooses",
  keys: "which of the caller's own sends the server already has",
  surface: "which saved-view surface is being asked about, not a filter on it",
  scope:
    "#693: 'this one' or 'this and future' on a repeating task's tag or " +
    "delete route, not a lens on the list",
  field: "#291 contact-field filter — the contacts list is not a saved-view " +
    "surface",
  value: "the answer for `field`, same surface",
};

describe("#519 the saved-view allow-list knows every filter its surface has", () => {
  it("reads the routes at all, so a passing run means something", () => {
    // A regex that matched nothing would make both assertions below vacuous —
    // which is the exact family of failure this file belongs to.
    expect(queryKeys("conversations.ts").size).toBeGreaterThan(5);
    expect(queryKeys("tasks.ts").size).toBeGreaterThan(5);
  });

  it.each([
    ["conversations", "conversations.ts"],
    ["tasks", "tasks.ts"],
  ])("%s: every filter the list accepts can be saved", (surface, file) => {
    const saveable = new Set(
      savedViewFilterKeys(surface as "conversations" | "tasks"),
    );
    const missing = [...queryKeys(file)]
      .filter((key) => !saveable.has(key))
      .filter((key) => !(key in NOT_A_FILTER));

    expect(
      missing,
      `GET /v1/${surface} accepts these, and a saved view cannot hold them:\n` +
        `  ${missing.join("\n  ")}\n\n` +
        `A view saved with one reopens as the UNFILTERED list — no error, no ` +
        `empty state, just every row where somebody expected a few. Add it to ` +
        `FILTERS in packages/shared/src/saved-views.ts, or to NOT_A_FILTER ` +
        `here with the reason it is not one.`,
    ).toEqual([]);
  });

  it("keeps the not-a-filter list honest — every entry is still a parameter", () => {
    // A stale exemption reads as a considered decision about something that no
    // longer exists, and silently covers whatever takes that name next.
    const all = new Set([
      ...queryKeys("conversations.ts"),
      ...queryKeys("tasks.ts"),
      ...queryKeys("saved-views.ts"),
      ...queryKeys("contacts.ts"),
    ]);
    const gone = Object.keys(NOT_A_FILTER).filter((key) => !all.has(key));
    expect(gone, "Exempted parameters no route reads any more:").toEqual([]);
  });

  it("the allow-list holds nothing the list endpoint would ignore", () => {
    // The other direction. A filter a view can store but the list does not
    // read is a lens that appears to work and changes nothing — worse than
    // being unable to save it, because it looks applied.
    for (const [surface, file] of [
      ["conversations", "conversations.ts"],
      ["tasks", "tasks.ts"],
    ] as const) {
      const accepted = queryKeys(file);
      const dead = savedViewFilterKeys(surface).filter(
        (key) =>
          !accepted.has(key) &&
          // #508: resolved to the caller at request time by each client, so it
          // is never a query parameter of its own.
          key !== "assigned_to_me" &&
          // #689 G: how a view lays the board out. Read by the clients, never
          // sent to the list.
          !["group", "layout", "columns", "due_relative"].includes(key),
      );
      expect(
        dead,
        `${surface} views can store these, and GET /v1/${surface} does not ` +
          `read them — the filter would look applied and do nothing:`,
      ).toEqual([]);
    }
  });
});
