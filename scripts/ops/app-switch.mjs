/**
 * [D275] Switch one connected app off for every workspace, or every app at
 * once, and put it back on. No deploy: an app's next request reads the switch.
 *
 *   node scripts/ops/app-switch.mjs --list
 *   node scripts/ops/app-switch.mjs --app sample_app --off --note "its maker asked" --apply
 *   node scripts/ops/app-switch.mjs --everything --off --note "looking into something" --apply
 *   node scripts/ops/app-switch.mjs --app sample_app --on --note "all clear" --apply
 *
 * WHAT OFF DOES. Every workspace's connection to the app answers with nothing
 * from its next request, and nobody can connect it meanwhile. Nothing is
 * disconnected and no token is spent, so the app carries on by itself once the
 * switch is back on. `--everything` is every app, and people go on working in
 * Loonext as before.
 *
 * OFF IS THE SERVER'S, BACK ON IS NOT. Off is pressed the way the server
 * presses it. Back on is for the database's owner alone, so whoever holds the
 * server's sign-in cannot undo a switch we pressed: it works only beside the
 * database (scripts/amazon/build.sh), which signs in as the owner.
 *
 * AN APP IS NAMED BY ITS ID in packages/shared/data/registered-apps.json. Off
 * for an id that is not in that list is refused: a switch pressed for a
 * mistyped name would be off for nobody while we believed otherwise. Back on
 * takes any id that is off now, so a name that left the list, or one the
 * server pressed, can always be put back.
 *
 * IF A PRESS SAYS LOCK TIMEOUT, a press or a back on of the same switch was
 * left unfinished. If it was not ours, end the server's database sessions.
 * Then press again.
 *
 * THE NOTE IS REQUIRED BOTH WAYS and is kept in the row, which is also the
 * history. It is never read back or printed: ops.yml's log is public.
 *
 * Dry run by default, like every script here.
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { fail, runScript, showRows } from "./lib.mjs";

const APP_ID = /^[a-z][a-z0-9_]{1,39}$/;

/** The ids of the apps we registered, from the one list. */
export function registeredAppIds() {
  const file = join(import.meta.dirname, "..", "..", "packages", "shared", "data", "registered-apps.json");
  const list = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(list)) throw new TypeError("registered-apps.json is not a list");
  return list.map((app) => app?.id).filter((id) => typeof id === "string");
}

/**
 * What was asked for, or a thrown sentence saying what is wrong with it.
 * `{ list: true }`, or `{ what, app, on, note }` as the database names them.
 */
export function switchAsked(args, listed) {
  if (args.list === true) return { list: true };

  const everything = args.everything === true;
  const named = args.app !== undefined;
  if (everything === named) throw new Error("name one of --app <id> and --everything (or --list).");
  if (named && (typeof args.app !== "string" || !APP_ID.test(args.app))) {
    throw new Error("--app takes an app's id: lowercase letters, digits and '_', starting with a letter.");
  }

  const on = args.on === true;
  const off = args.off === true;
  if (on === off) throw new Error("say one of --on and --off.");
  // Back on is checked against what is off now, not against the list.
  if (named && off && !listed.includes(args.app)) {
    throw new Error(
      `${args.app} is not an id in packages/shared/data/registered-apps.json, ` +
        "so a switch for it would be off for nobody.",
    );
  }

  const note = typeof args.note === "string" ? args.note.trim() : "";
  // The table holds the same rule. Said here first, so a dry run says it too.
  if (note.length < 3 || note.length > 200 || /\p{Cc}/u.test(note)) {
    throw new Error('--note "<why>" is required: one line of 3 to 200 characters. It is the history.');
  }

  return { what: everything ? "everything" : "app", app: everything ? null : args.app, on, note };
}

const named = (asked) => (asked.what === "everything" ? "every connected app" : asked.app);

async function main() {
  await runScript("app-switch", async ({ args, apply, db, script }) => {
    let asked;
    try {
      asked = switchAsked(args, registeredAppIds());
    } catch (error) {
      fail(error.message);
    }

    // What is off, since when and by which sign-in: the server's or ours. Why is in the
    // table, and stays there.
    const offNow = await db.rpc("app_switches_now");
    showRows(
      "Off now",
      offNow.map((row) => ({ what: row.what, app: row.registered_app ?? "-", off_at: row.off_at, by: row.off_by })),
    );
    if (asked.list) return;

    const isOff = offNow.some((row) => row.what === asked.what && (row.registered_app ?? null) === asked.app);
    const params = { p_what: asked.what, p_registered_app: asked.app, p_reason: asked.note };

    if (!asked.on) {
      if (isOff) {
        console.log(`  ${named(asked)} is off already. Nothing to do.\n`);
        return;
      }
      console.log(
        `  Switching OFF ${named(asked)}, for every workspace, from its next request.\n` +
          "  Nobody can connect it meanwhile. Nothing is disconnected, so it carries on\n" +
          "  once it is back on. Back on runs beside the database only.\n",
      );
      if (!apply) return;
      // Off only when the database answers with the row that is off.
      let id = null;
      try {
        id = await db.rpc("app_switch_off", params);
      } catch (error) {
        // Beside the database the reason is in psql's own lines above, not in this error.
        fail(
          `${named(asked)} is NOT off: ${error.message}\n` +
            '  If this says "lock timeout", a press or a back on of the same switch was left\n' +
            "  unfinished. If it was not ours, end the server's database sessions. Then press again.",
        );
      }
      if (typeof id !== "string" || id === "") fail(`${named(asked)} is NOT off: the database gave no answer. Press again.`);
      console.log(`  ${script}: ${named(asked)} is off.\n`);
      return;
    }

    if (!isOff) fail(`${named(asked)} is not off.`);
    if (typeof db.ownerRpc !== "function") {
      fail(
        "putting a switch back on is the database owner's, and this is the server's way in.\n" +
          "  Run it beside the database: bash scripts/amazon/build.sh main app-switch ... --on --apply",
      );
    }
    console.log(`  Putting ${named(asked)} back ON, for every workspace, from its next request.\n`);
    if (!apply) return;
    const id = await db.ownerRpc("app_switch_on", params);
    if (!id) fail(`${named(asked)} was not off any more. Nothing was changed.`);
    console.log(`  ${script}: ${named(asked)} is back on.\n`);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) await main();
