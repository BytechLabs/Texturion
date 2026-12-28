#!/usr/bin/env bash
# Can the database be put back? To any minute of the last 35 days, and before that to one of
# the weekly copies (docs/DISASTER-RECOVERY.md, D305).
# .github/workflows/ops.yml asks every day.
set -euo pipefail
source "$(dirname "$0")/sign-in.sh"

database="$(aws rds describe-db-instances --db-instance-identifier loonext --query 'DBInstances[0]' --output json)"
vault="$(aws backup describe-backup-vault --backup-vault-name loonext --output json)"
copies="$(aws backup list-recovery-points-by-backup-vault --backup-vault-name loonext --output json)"

# A copy made by hand for a shorter time doesn't count as the week's. Before the first one is
# due, the vault's own age is what counts.
jq -rn --argjson database "$database" --argjson vault "$vault" --argjson copies "$copies" '
  def age: (now - ((. // "1970-01-01T00:00:00Z") | sub("\\.[0-9]+"; "") | sub("\\+00:00$"; "Z") | fromdate));
  [ ($database
        | (if .BackupRetentionPeriod < 35 then "only \(.BackupRetentionPeriod) days are kept" else empty end),
          (if .DeletionProtection then empty else "it can be deleted by accident" end),
          (if .StorageEncrypted then empty else "it is not encrypted" end),
          (.LatestRestorableTime | age / 60 | floor
            | if . > 60 then "the newest moment it can go back to is \(.) minutes ago" else empty end)),
      ([ $copies.RecoveryPoints[]
          | select(.Status == "COMPLETED" and .Lifecycle.DeleteAfterDays >= 90) | .CreationDate ]
        | (max // $vault.CreationDate) | age / 86400
        | if . > 8 then "there is no weekly copy of the last 8 days" else empty end) ]
  | if length == 0 then "The database can go back to any minute of the last 35 days, and to its weekly copies."
    else "The database\u0027s backups need a look: \(join(", ")).\n" | halt_error(1) end'
