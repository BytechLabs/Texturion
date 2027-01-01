#!/usr/bin/env bash
# Sets up what brings a company back (D334, docs/RESTORE.md), or brings it up to date:
# the function, the steps, the roles and the alarms of docs/deploy/amazon-restore.yaml.
# Whoever runs it is signed in to AWS. Run it again after a change of apps/api/src/restore-job,
# scripts/amazon/restore-steps.mjs or the template. It makes no key and starts nothing.
#
#   bash scripts/amazon/restore.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
source scripts/amazon/sign-in.sh

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# The function, in one file. pg can do without its native part.
esbuild="$(node -p 'require.resolve("esbuild/bin/esbuild", { paths: [require.resolve("wrangler", { paths: ["apps/api"] })] })')"
"$esbuild" apps/api/src/restore-job/lambda.ts --bundle --platform=node --target=node24 --format=cjs \
  --external:pg-native --log-level=warning --outfile="$work/index.js"
(cd "$work" && python3 -m zipfile -c code.zip index.js)

node scripts/amazon/restore-steps.mjs docs/deploy/amazon-restore.yaml > "$work/template.yaml"

# What is there already, by the names Amazon gave it.
part() {
  aws cloudformation describe-stack-resource --stack-name loonext --logical-resource-id "$1" \
    --query StackResourceDetail.PhysicalResourceId --output text
}
database="$(aws rds describe-db-instances --db-instance-identifier loonext --query 'DBInstances[0]' --output json)"
of() { jq -er "$1" <<< "$database"; }
settings="$(part Settings)"
# The steps give a copy the same settings, so the database has to have these.
[ "$(of '.DBParameterGroups[0].DBParameterGroupName')" = "$settings" ]

aws cloudformation deploy --stack-name loonext-restore --template-file "$work/template.yaml" \
  --capabilities CAPABILITY_NAMED_IAM --no-fail-on-empty-changeset --parameter-overrides \
  "Vpc=$(of .DBSubnetGroup.VpcId)" \
  "Subnets=$(of '[.DBSubnetGroup.Subnets[].SubnetIdentifier] | join(",")')" \
  "SubnetGroup=$(of .DBSubnetGroup.DBSubnetGroupName)" \
  "Door=$(part Door)" \
  "Settings=$settings" \
  "Alerts=$(part Alerts)" \
  "LiveHost=$(of .Endpoint.Address)" \
  "LiveResourceId=$(of .DbiResourceId)"

aws lambda update-function-code --function-name loonext-restore --zip-file "fileb://$work/code.zip" \
  --query CodeSha256 --output text
aws lambda wait function-updated-v2 --function-name loonext-restore
echo "The restore is set up."
