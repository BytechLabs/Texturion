/**
 * [#249] Ask production what its backup posture actually IS.
 *
 *   SUPABASE_ACCESS_TOKEN=... SUPABASE_PROJECT_REF=... node scripts/ops/verify-backup-posture.mjs
 *
 * ---------------------------------------------------------------------------
 * WHY THIS EXISTS.
 *
 * #249 was filed because we had a backup plan and no evidence it worked.
 * `backup-drill.mjs` answered half of that — the logical restore path, measured.
 * The other half was a *claim about the platform*: D74 recorded **RPO 5 minutes**
 * on the grounds that it "is what Supabase PITR's WAL granularity gives us", and
 * `DISASTER-RECOVERY.md` carried a row marked *pending verification* saying so.
 *
 * Nobody had checked. That is the same shape as the thing #249 complained about,
 * one level up: an unverified number in a binding document, which is exactly the
 * number that gets quoted into a security questionnaire.
 *
 * It did not need a dashboard visit. The Management API answers it, read-only,
 * with a Supabase access token, so this is a script rather than a task.
 *
 * WHAT IT PRINTS, and why each line is load-bearing:
 *
 *   pitr_enabled   Whether point-in-time recovery is on. If FALSE, the real RPO
 *                  is the gap since the last daily backup — up to 24 hours — and
 *                  any tighter number in our docs is a wish.
 *   walg_enabled   WAL-G is running, which is how the daily physical backups are
 *                  taken. It being true does NOT imply PITR: the daily snapshot
 *                  and continuous WAL retention are separately billed things,
 *                  and conflating them is the mistake D74 made.
 *   the window     Oldest and newest backup, and the count. This is the actual
 *                  recovery envelope: you cannot restore to a moment older than
 *                  the oldest backup, whatever the retention setting claims.
 *
 * Read-only. It takes no dump, holds no data, and touches nothing. Run it by
 * hand; Supabase's Database > Backups page shows the same list.
 *
 * Exits 1 while PITR is off, so it can gate answering a security questionnaire
 * or quoting an RPO anywhere: a non-zero exit is the script refusing to let the
 * tighter claim be made.
 *
 * WITH --newest it asks one other question: did last night's backup happen? It
 * exits 1 when the newest backup failed, is missing or is over MAX_AGE_HOURS
 * old, whatever PITR says, and prints no project ref. .github/workflows/ops.yml
 * runs that every day.
 */
import { resolve } from "node:path";

const API = "https://api.supabase.com/v1";

/** Backups are daily; the rest is room for one that starts late. */
const MAX_AGE_HOURS = 30;

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(
      `Missing ${name}. Both are CLI-only credentials — see the commented ` +
        `block in apps/api/.dev.vars.`,
    );
    process.exit(2);
  }
  return value;
}

/** Hours between two ISO instants, one decimal place. */
function hoursBetween(fromIso, toIso) {
  const ms = new Date(toIso).getTime() - new Date(fromIso).getTime();
  return Math.round((ms / 3_600_000) * 10) / 10;
}

/** What is wrong with the newest backup in the Management API's answer, or null. */
export function newestBackupProblem(data, now = new Date()) {
  // With PITR on there may be no daily rows, only the window it can restore to.
  const latest = data.physical_backup_data?.latest_physical_backup_date_unix;
  const rows = [
    ...(data.backups ?? []),
    ...(data.pitr_enabled === true && latest
      ? [{ inserted_at: new Date(latest * 1000).toISOString(), status: "COMPLETED" }]
      : []),
  ].toSorted((a, b) => new Date(b.inserted_at) - new Date(a.inserted_at));
  if (rows.length === 0) return "there is no backup at all";
  if (rows[0].status === "FAILED") return `the newest backup, from ${rows[0].inserted_at}, failed`;
  // One still running is not a backup yet, so the age is the last finished one's.
  const done = rows.find((row) => row.status === "COMPLETED");
  if (!done) return "no backup in the list has completed";
  const age = hoursBetween(done.inserted_at, now.toISOString());
  if (!(age <= MAX_AGE_HOURS)) return `the newest completed backup is ${age}h old, over ${MAX_AGE_HOURS}h`;
  return null;
}

async function main() {
  const token = required("SUPABASE_ACCESS_TOKEN");
  const ref = required("SUPABASE_PROJECT_REF");

  const response = await fetch(`${API}/projects/${ref}/database/backups`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    console.error(
      `Management API answered HTTP ${response.status}. A 401 means the token ` +
        `is wrong or expired; a 404 means the project ref is.`,
    );
    process.exit(1);
  }
  const data = await response.json();

  if (process.argv.includes("--newest")) {
    const problem = newestBackupProblem(data);
    if (problem) {
      console.error(
        `Production's database backup needs a look: ${problem}. Supabase's ` +
          `Database > Backups page has the list; docs/DISASTER-RECOVERY.md says what to do.`,
      );
      process.exit(1);
    }
    console.log(`The newest database backup completed within the last ${MAX_AGE_HOURS} hours.`);
    return;
  }

  const backups = (data.backups ?? [])
    .map((row) => row.inserted_at)
    .toSorted();

  const pitr = data.pitr_enabled === true;
  console.log(`project        ${ref} (${data.region ?? "unknown region"})`);
  console.log(`pitr_enabled   ${pitr}`);
  console.log(`walg_enabled   ${data.walg_enabled === true}`);
  console.log(`backups        ${backups.length}`);
  if (backups.length > 0) {
    const newest = backups[backups.length - 1];
    console.log(`oldest         ${backups[0]}`);
    console.log(`newest         ${newest}`);
    console.log(
      `age of newest  ${hoursBetween(newest, new Date().toISOString())}h`,
    );
  }

  console.log("");
  if (pitr) {
    console.log(
      "RPO: minutes. PITR is on, so recovery is to an arbitrary point inside " +
        "the retention window. D74's 5-minute figure is supportable.",
    );
  } else {
    console.log(
      "RPO: UP TO 24 HOURS. PITR is OFF — the only restore points are the " +
        "daily physical backups above. Any tighter RPO in our documents is a " +
        "wish, and must not be quoted to a customer or a questionnaire.",
    );
    console.log(
      "Enabling PITR is a paid add-on and a founder decision. Until it is on, " +
        "24 hours is the honest number.",
    );
  }

  process.exit(pitr ? 0 : 1);
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) await main();
