#!/usr/bin/env bash
# Can the database be put back to a few minutes ago? Amazon keeps every change of the
# last 14 days (docs/DISASTER-RECOVERY.md). .github/workflows/ops.yml asks every day.
set -euo pipefail
source "$(dirname "$0")/sign-in.sh"

aws rds describe-db-instances --db-instance-identifier loonext --query 'DBInstances[0]' --output json |
  jq -r '
    [ (if .BackupRetentionPeriod < 14 then "only \(.BackupRetentionPeriod) days are kept" else empty end),
      (if .DeletionProtection then empty else "it can be deleted by accident" end),
      (if .StorageEncrypted then empty else "it is not encrypted" end),
      ((now - ((.LatestRestorableTime // "1970-01-01T00:00:00Z") | sub("\\.[0-9]+"; "") | sub("\\+00:00$"; "Z") | fromdate)) / 60 | floor
        | if . > 60 then "the newest moment it can go back to is \(.) minutes ago" else empty end) ]
    | if length == 0 then "The database can go back to any minute of the last 14 days."
      else "The database\u0027s backups need a look: \(join(", ")).\n" | halt_error(1) end'
