// The first migrations are one file now. A database that ran them must never run it.
import assert from "node:assert/strict";
import { test } from "node:test";

import { migrations, waitingAfter } from "../../plain-postgres/migrations.mjs";

const all = migrations().map(({ file }) => file);
const [baseline] = all;
const LAST_OLD = "20261231235000_a_used_link_says_what_became_of_it.sql";
const waiting = (...applied) => waitingAfter(new Set(applied)).map(({ file }) => file);

test("the baseline comes first", () => assert.match(baseline, /_baseline\.sql$/));

test("a new database runs every file", () => assert.deepEqual(waiting(), all));

test("one that ran the old files gets only the newer ones", () => {
  assert.deepEqual(waiting("20260701000100_extensions_and_enums.sql", LAST_OLD), all.slice(1));
  assert.deepEqual(waiting(LAST_OLD, ...all.slice(1, 4)), all.slice(4));
});

test("one that ran the baseline doesn't run it again", () => assert.deepEqual(waiting(baseline), all.slice(1)));

test("one that stopped among the old files is refused", () =>
  assert.throws(() => waiting("20260701000100_extensions_and_enums.sql"), /can't bring it up to date/));
