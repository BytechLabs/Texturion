#!/usr/bin/env bash
# Run a command as the database's owner, from inside its build project.
#
#   bash scripts/amazon/with-database.sh node scripts/amazon/migrate.mjs
#
# DOOR (the security group) and PGHOST come from the build project.
set -euo pipefail

here="$(curl -fsS https://checkip.amazonaws.com)/32"
rule=(--group-id "$DOOR" --protocol tcp --port 5432 --cidr "$here")
aws ec2 authorize-security-group-ingress "${rule[@]}" >/dev/null
trap 'aws ec2 revoke-security-group-ingress "${rule[@]}" >/dev/null' EXIT

export PGHOST PGUSER=postgres PGDATABASE=postgres PGSSLMODE=verify-full PGSSLROOTCERT=/tmp/rds.pem
if [ -z "${PGPASSWORD:-}" ]; then
  PGPASSWORD="$(aws rds generate-db-auth-token --hostname "$PGHOST" --port 5432 --username postgres)"
fi
export PGPASSWORD
"$@"
