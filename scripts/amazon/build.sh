#!/usr/bin/env bash
# Run something beside the production database, in its build project, and wait.
#
#   bash scripts/amazon/build.sh <commit>                          the migrations
#   bash scripts/amazon/build.sh <commit> set-flag --key kill:ai   a scripts/ops command
#
# The project clones the commit from GitHub, so it has to be pushed. Everything the
# command prints comes back here, and in a GitHub job that is public.
set -euo pipefail
cd "$(dirname "$0")"
source ./sign-in.sh

commit="$1"
shift
start=(--project-name loonext-migrate --source-version "$commit" --query build.id --output text)
if [ $# -gt 0 ]; then
  start+=(--buildspec-override file://ops.buildspec.yml --environment-variables-override
    "$(jq -cn '[{name: "OPS", value: ($ARGS.positional | tojson)}]' --args -- "$@")")
fi

id="$(aws codebuild start-build "${start[@]}")"
status=IN_PROGRESS
while [ "$status" = IN_PROGRESS ]; do
  sleep 5
  status="$(aws codebuild batch-get-builds --ids "$id" --query 'builds[0].buildStatus' --output text)"
done
sleep 5 # the last lines come a moment after the end
page=(--log-group-name /loonext/migrate --log-stream-name "${id#*:}" --start-from-head)
token=""
while answer="$(aws logs get-log-events "${page[@]}" ${token:+--next-token "$token"} --output json)"; do
  jq -rj '.events[].message' <<<"$answer" | grep -v '^\[Container\]' || true
  next="$(jq -r .nextForwardToken <<<"$answer")"
  [ "$next" != "$token" ] || break # the same one again is the end
  token="$next"
done
echo "The build says $status"
[ "$status" = SUCCEEDED ]
