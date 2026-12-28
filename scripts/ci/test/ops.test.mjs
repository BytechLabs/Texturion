import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { newestBackupProblem } from "../../ops/verify-backup-posture.mjs";
import { lockedFilesProblem } from "../../ops/verify-locked-files.mjs";
import { isRefused } from "../../ops/verify-release-token.mjs";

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
  assert.match(ops, /build\.sh "\$GITHUB_SHA" app-switch/);
  assert.doesNotMatch(ops, /secrets\./);
});

/** Runs check-backups.sh with an `aws` that gives these answers. */
function checkBackups({ database = {}, vaultDaysOld = 100, copies = [] }) {
  const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString().replace("Z", "+00:00");
  const answers = {
    "describe-db-instances": {
      BackupRetentionPeriod: 35,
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

test("the backups are fine with a copy from this week", () => {
  const run = checkBackups({ copies: [[1, 90], [8, 90]] });
  assert.equal(run.says, "The database can go back to any minute of the last 35 days, and to its weekly copies.\n");
  assert.ok(run.ok);
});

test("a new vault has until its first copy is due", () => {
  assert.ok(checkBackups({ vaultDaysOld: 5 }).ok);
});

test("a missing, old, failed or short-lived copy is noticed", () => {
  for (const copies of [[], [[9, 90]], [[1, 90, "PARTIAL"]], [[1, 7]]]) {
    const run = checkBackups({ copies });
    assert.ok(!run.ok);
    assert.match(run.says, /look: there is no weekly copy of the last 8 days\.\n/);
  }
});

test("the database's own backups are still looked at", () => {
  const run = checkBackups({
    database: { BackupRetentionPeriod: 14, LatestRestorableTime: undefined },
    copies: [[1, 90]],
  });
  assert.ok(!run.ok);
  assert.match(run.says, /only 14 days are kept, the newest moment it can go back to is \d+ minutes ago/);
});

test("the copies of deleted files are locked, deleted after 90 days, and private", () => {
  const good = {
    lock: { rules: [{ enabled: true, condition: { type: "Age", maxAgeSeconds: 7_776_000 } }] },
    lifecycle: {
      rules: [{ enabled: true, conditions: { prefix: "" }, deleteObjectsTransition: { condition: { type: "Age", maxAge: 7_776_000 } } }],
    },
    publicAddress: { enabled: false },
    domains: { domains: [] },
  };
  assert.equal(lockedFilesProblem(good), null);
  const [lock] = good.lock.rules;
  const [end] = good.lifecycle.rules;
  for (const rule of [{ ...lock, enabled: false }, { ...lock, prefix: "attachments/" }, { ...lock, condition: { type: "Age", maxAgeSeconds: 86_400 } }]) {
    assert.match(lockedFilesProblem({ ...good, lock: { rules: [rule] } }), /not locked/);
  }
  assert.match(lockedFilesProblem({ ...good, lock: {} }), /not locked/);
  assert.match(lockedFilesProblem({ ...good, lock: { rules: [lock, { enabled: true, condition: { type: "Indefinite" } }] } }), /not locked/);
  assert.match(lockedFilesProblem({ ...good, lifecycle: { rules: [{ ...end, conditions: { prefix: "x/" } }] } }), /does not delete/);
  assert.match(lockedFilesProblem({ ...good, publicAddress: { enabled: true } }), /public address/);
  assert.match(lockedFilesProblem({ ...good, domains: { domains: [{}] } }), /public address/);
});

test("no other Worker is connected to the copies of deleted files", () => {
  const configs = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "*wrangler*.jsonc"], {
    cwd: join(import.meta.dirname, "..", "..", ".."),
    encoding: "utf8",
  }).trim().split("\n");
  const connected = configs.filter((file) =>
    readFileSync(new URL(`../../../${file}`, import.meta.url), "utf8").includes('"loonext-deleted-files"'));
  assert.deepEqual(connected, ["apps/api/wrangler.keeper.jsonc"]);
});

test("a missing right is told apart from a missing name", () => {
  assert.equal(isRefused({ status: 403, errors: [] }), true);
  assert.equal(isRefused({ status: 400, errors: [{ code: 10_000 }] }), true);
  assert.equal(isRefused({ status: 400, errors: [{ code: 11_003 }] }), false);
});
