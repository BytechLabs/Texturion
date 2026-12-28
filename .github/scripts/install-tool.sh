#!/usr/bin/env bash
# Installs one command-line tool a workflow needs, from a release file whose
# SHA-256 is written below, and puts it on PATH for the steps that follow.
#
#   bash .github/scripts/install-tool.sh gitleaks
#
# This is the only place a workflow downloads a program: scripts/check-action-pins.mjs
# refuses `npx`, `brew install` and a bare download anywhere else. A file whose
# checksum differs is deleted before it is unpacked or run.
#
# To move a version, change it here with the checksum of the new file, compared
# with the one its publisher lists on the release.
set -euo pipefail

usage() {
  echo "usage: install-tool.sh <gitleaks|pnpm|posthog-cli|supabase|ws|xcodegen>" >&2
  exit 2
}

[ $# -eq 1 ] || usage
name="$1"
bin="."
case "$name" in
  gitleaks)
    version=8.28.0
    url="https://github.com/gitleaks/gitleaks/releases/download/v$version/gitleaks_${version}_linux_x64.tar.gz"
    sha256=a65b5253807a68ac0cafa4414031fd740aeb55f54fb7e55f386acb52e6a840eb
    ;;
  # The version package.json's `packageManager` names; the check below holds the two equal.
  pnpm)
    version=9.9.0
    url="https://registry.npmjs.org/pnpm/-/pnpm-$version.tgz"
    sha256=7a4261e50d9a44d9240baf6c9d6e10089dcf0a79d0007f2a26985a6927324177
    bin=shims
    ;;
  # The @posthog/cli npm package is a wrapper that downloads this same file
  # without checking it, so a lockfile entry for it would not pin the program.
  posthog-cli)
    version=0.18.10
    case "$(uname -s)-$(uname -m)" in
      Linux-x86_64)
        target=x86_64-unknown-linux-gnu
        sha256=29f2d4409f08205bab7d52f9cc919e964ea2c867ec568b3acdd9ee3eb4149c3d
        ;;
      Darwin-arm64)
        target=aarch64-apple-darwin
        sha256=ac3610273be3c7bfd31b0e7f81d8b35119543bf66b99f669d1ec50abbb36d0da
        ;;
      Darwin-x86_64)
        target=x86_64-apple-darwin
        sha256=31340b1936e36e93fbb6759a506f9cf2b55057bcdf5d18113d67f90d9ebe7e58
        ;;
      *)
        echo "::error::No checksum for posthog-cli on $(uname -s) $(uname -m)" >&2
        exit 1
        ;;
    esac
    url="https://github.com/PostHog/posthog/releases/download/posthog-cli/v$version/posthog-cli-$target.tar.gz"
    bin="posthog-cli-$target"
    ;;
  supabase)
    version=2.109.1
    url="https://github.com/supabase/cli/releases/download/v$version/supabase_${version}_linux_amd64.tar.gz"
    sha256=36d87b7fe6b4bcfe89ac47a4354e526cff22480224de426d7b370f6934556976
    ;;
  # A library, not a command: the iOS QA fixture server loads it through NODE_PATH.
  ws)
    version=8.21.0
    url="https://registry.npmjs.org/ws/-/ws-$version.tgz"
    sha256=d08b726b3aae3a0fed5218a0d9a4b2ac8d75d4ad453a9271db55fe38e94eb4cf
    bin=
    ;;
  xcodegen)
    version=2.49.1
    url="https://github.com/yonaskolb/XcodeGen/releases/download/$version/xcodegen.zip"
    sha256=85a9fc411a8d0c1679093b9cd56f6cc4d6b360758eb8a0819cc730e10730f63b
    bin=xcodegen/bin
    ;;
  *) usage ;;
esac

root="${RUNNER_TEMP:?RUNNER_TEMP is not set}/tools/$name"
archive="$root.download"
rm -rf "$root" "$archive"
mkdir -p "$root"

curl -fsSL --retry 3 --proto '=https' --proto-redir '=https' -o "$archive" "$url"
if command -v sha256sum >/dev/null; then
  actual=$(sha256sum "$archive" | cut -d' ' -f1)
else
  actual=$(shasum -a 256 "$archive" | cut -d' ' -f1)
fi
if [ "$actual" != "$sha256" ]; then
  rm -f "$archive"
  echo "::error::$name $version has checksum $actual, not the expected $sha256" >&2
  exit 1
fi

case "$url" in
  *.zip) unzip -q "$archive" -d "$root" ;;
  *) tar -xzf "$archive" -C "$root" ;;
esac
rm -f "$archive"

case "$name" in
  pnpm)
    repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
    if ! grep -q "\"packageManager\": \"pnpm@$version\"" "$repo/package.json"; then
      echo "::error::install-tool.sh installs pnpm $version, which is not the version package.json names" >&2
      exit 1
    fi
    mkdir -p "$root/$bin"
    printf '#!/bin/sh\nexec node "%s/package/bin/pnpm.cjs" "$@"\n' "$root" > "$root/$bin/pnpm"
    chmod +x "$root/$bin/pnpm"
    ;;
  ws)
    mkdir -p "$root/node_modules"
    mv "$root/package" "$root/node_modules/ws"
    echo "NODE_PATH=$root/node_modules" >> "$GITHUB_ENV"
    ;;
esac

if [ -n "$bin" ]; then
  echo "$root/$bin" >> "$GITHUB_PATH"
fi
echo "$name $version installed; its checksum matches."
