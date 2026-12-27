import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { newestBackupProblem } from "../../ops/verify-backup-posture.mjs";

const NOW = new Date("2026-12-25T13:00:00Z");
const row = (hoursAgo, status = "COMPLETED") => ({
  inserted_at: new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString(),
  status,
});

test("a backup from last night is fine, in any order", () => {
  assert.equal(newestBackupProblem({ backups: [row(50), row(2), row(26)] }, NOW), null);
  assert.equal(newestBackupProblem({ backups: [row(0.1, "PENDING"), row(24)] }, NOW), null);
});

test("a missing, failed, unfinished or old backup is a problem", () => {
  assert.match(newestBackupProblem({}, NOW), /no backup at all/);
  assert.match(newestBackupProblem({ backups: [row(26), row(2, "FAILED")] }, NOW), /failed/);
  assert.match(newestBackupProblem({ backups: [row(2, "PENDING")] }, NOW), /no backup in the list has completed/);
  assert.match(newestBackupProblem({ backups: [row(31)] }, NOW), /31h old/);
  assert.match(newestBackupProblem({ backups: [{ status: "COMPLETED" }] }, NOW), /old/);
});

test("point-in-time recovery counts its own latest backup", () => {
  const at = (hoursAgo) => ({
    pitr_enabled: true,
    backups: [],
    physical_backup_data: { latest_physical_backup_date_unix: NOW.getTime() / 1000 - hoursAgo * 3600 },
  });
  assert.equal(newestBackupProblem(at(3), NOW), null);
  assert.match(newestBackupProblem(at(40), NOW), /40h old/);
});

test("ops.yml checks the backups on a schedule, and holds no key of a database", () => {
  const ops = readFileSync(new URL("../../../.github/workflows/ops.yml", import.meta.url), "utf8");
  assert.match(ops, /schedule:[\s\S]*?- cron:/);
  assert.match(ops, /run: bash scripts\/amazon\/check-backups\.sh/);
  assert.match(ops, /build\.sh "\$GITHUB_SHA" set-flag/);
  assert.doesNotMatch(ops, /secrets\./);
});

/** Runs check-backups.sh with an `aws` that gives these answers. */
function checkBackups({ database = {}, vaultDaysOld = 100, copies = [] }) {
  const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString().replace("Z", "+00:00");
  const answers = {
    "describe-db-instances": {
      BackupRetentionPeriod: 14,
      DeletionProtection: true,
      StorageEncrypted: true,
      LatestRestorableTime: daysAgo(0.003),
      ...database,
    },
    "describe-backup-vault": { CreationDate: daysAgo(vaultDaysOld) },
    "list-recovery-points-by-backup-vault": {
      RecoveryPoints: copies.map(([days, keptFor, status = "COMPLETED"]) => ({
        CreationDate: daysAgo(days),
        Status: status,
        Lifecycle: { DeleteAfterDays: keptFor },
      })),
    },
  };
  const folder = mkdtempSync(join(tmpdir(), "check-backups-"));
  for (const [call, answer] of Object.entries(answers)) {
    writeFileSync(join(folder, `${call}.json`), JSON.stringify(answer));
  }
  writeFileSync(join(folder, "aws"), `#!/bin/sh\ncat "${folder}/$2.json"\n`, { mode: 0o755 });
  const script = new URL("../../amazon/check-backups.sh", import.meta.url).pathname;
  const run = spawnSync("bash", [script], {
    encoding: "utf8",
    env: { PATH: `${folder}:${process.env.PATH}` },
  });
  return { ok: run.status === 0, says: run.stdout + run.stderr };
}

test("the backups are fine when both kinds of copy are there", () => {
  const run = checkBackups({ copies: [[1, 28], [8, 28], [20, 92]] });
  assert.equal(run.says, "The database can go back to any minute of the last 14 days, and to its weekly and end-of-month copies.\n");
  assert.ok(run.ok);
});

test("a new vault has until its first copy is due", () => {
  assert.ok(checkBackups({ vaultDaysOld: 5 }).ok);
});

test("a missing, old or failed copy is noticed", () => {
  const none = checkBackups({});
  assert.ok(!none.ok);
  assert.match(none.says, /no weekly copy of the last 8 days, there is no end-of-month copy of the last 32 days/);
  assert.match(checkBackups({ copies: [[9, 28], [3, 92]] }).says, /look: there is no weekly copy of the last 8 days\.\n/);
  assert.match(checkBackups({ copies: [[1, 28], [33, 92]] }).says, /look: there is no end-of-month copy/);
  assert.ok(!checkBackups({ copies: [[1, 28, "PARTIAL"], [3, 92]] }).ok);
});

test("the database's own backups are still looked at", () => {
  const run = checkBackups({
    database: { BackupRetentionPeriod: 7, LatestRestorableTime: undefined },
    copies: [[1, 28], [3, 92]],
  });
  assert.ok(!run.ok);
  assert.match(run.says, /only 7 days are kept, the newest moment it can go back to is \d+ minutes ago/);
});
