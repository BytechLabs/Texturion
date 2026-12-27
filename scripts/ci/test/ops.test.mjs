import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

test("ops.yml masks the project's address before any other step, and checks backups on a schedule", () => {
  const ops = readFileSync(new URL("../../../.github/workflows/ops.yml", import.meta.url), "utf8");
  const jobs = ops.split(/\n {4}steps:\n/).slice(1).filter((steps) => steps.includes("SUPABASE_URL"));
  assert.equal(jobs.length, 2);
  for (const steps of jobs) {
    const [firstStep] = steps.split(/^ {6}- /m).slice(1);
    assert.match(firstStep, /::add-mask::\$host/);
  }
  assert.match(ops, /schedule:[\s\S]*?- cron:/);
  assert.match(ops, /verify-backup-posture\.mjs --newest/);
});
