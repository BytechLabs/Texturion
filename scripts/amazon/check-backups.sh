#!/usr/bin/env bash
# Can the database be put back? To any minute of the last 14 days, and after that to one of
# the weekly or month-end copies (docs/DISASTER-RECOVERY.md, D305).
# .github/workflows/ops.yml asks every day.
set -euo pipefail
source "$(dirname "$0")/sign-in.sh"

database="$(aws rds describe-db-instances --db-instance-identifier loonext --query 'DBInstances[0]' --output json)"
vault="$(aws backup describe-backup-vault --backup-vault-name loonext --output json)"
copies="$(aws backup list-recovery-points-by-backup-vault --backup-vault-name loonext --output json)"

# "days" is what the plan in docs/deploy/amazon-database.yaml keeps a copy for, and that is
# how the two kinds are told apart. "late" is its rhythm and a day to finish.
jq -rn --argjson database "$database" --argjson vault "$vault" --argjson copies "$copies" '
  def age: (now - ((. // "1970-01-01T00:00:00Z") | sub("\\.[0-9]+"; "") | sub("\\+00:00$"; "Z") | fromdate));
  [ { name: "weekly", days: 28, late: 8 }, { name: "end-of-month", days: 92, late: 32 } ] as $kinds
  | [ ($database
        | (if .BackupRetentionPeriod < 14 then "only \(.BackupRetentionPeriod) days are kept" else empty end),
          (if .DeletionProtection then empty else "it can be deleted by accident" end),
          (if .StorageEncrypted then empty else "it is not encrypted" end),
          (.LatestRestorableTime | age / 60 | floor
            | if . > 60 then "the newest moment it can go back to is \(.) minutes ago" else empty end)),
      ($kinds[] as $kind
        # Before the first one is due, the vault itself is what counts.
        | [ $copies.RecoveryPoints[]
            | select(.Status == "COMPLETED" and .Lifecycle.DeleteAfterDays == $kind.days) | .CreationDate ]
        | (max // $vault.CreationDate) | age / 86400
        | if . > $kind.late then "there is no \($kind.name) copy of the last \($kind.late) days" else empty end) ]
  | if length == 0 then "The database can go back to any minute of the last 14 days, and to its weekly and end-of-month copies."
    else "The database\u0027s backups need a look: \(join(", ")).\n" | halt_error(1) end'
