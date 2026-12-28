#!/usr/bin/env bash
# Prints the id of a new iPhone simulator on an older iOS, and downloads that iOS
# from Apple when the runner doesn't have it.
#
#   bash .github/scripts/ios-simulator.sh 17.5
#
# The phone is an iPhone Xs: Apple stopped updating it at iOS 18, so it stands for
# the people who can't move to iOS 26.
set -euo pipefail

version=${1:?usage: ios-simulator.sh <version>}
device=com.apple.CoreSimulator.SimDeviceType.iPhone-XS

runtime() {
  xcrun simctl list runtimes available -j |
    jq -r --arg version "$version" \
      '[.runtimes[] | select(.platform == "iOS" and (.version == $version or (.version | startswith($version + "."))))] | last | .identifier // empty'
}

if [ -z "$(runtime)" ]; then
  for attempt in 1 2 3; do
    if xcodebuild -downloadPlatform iOS -buildVersion "$version" >&2; then break; fi
    [ "$attempt" -lt 3 ] || { echo "::error::Apple's servers did not deliver iOS $version." >&2; exit 1; }
    sleep 20
  done
  # A new runtime takes a moment to be listed.
  for _ in {1..30}; do
    [ -z "$(runtime)" ] || break
    sleep 5
  done
fi

id=$(runtime)
[ -n "$id" ] || { echo "::error::iOS $version is not installed." >&2; xcrun simctl list runtimes >&2; exit 1; }
# A new iOS prepares its libraries in the background, and an app started before that is done
# can take six minutes, which Xcode calls a hang. This waits until they are ready.
xcrun simctl runtime dyld_shared_cache update --all >&2 ||
  echo "::warning::iOS $version may still be preparing its libraries." >&2

xcrun simctl create "iPhone Xs, iOS $version" "$device" "$id"
