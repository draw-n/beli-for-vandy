#!/usr/bin/env bash
set -euo pipefail

tag=${1:?Release tag is required}
changelog=${2:?Changelog is required}
version=${tag#v}

awk -v heading="## [$version]" '
  index($0, heading) == 1 && (length($0) == length(heading) || substr($0, length(heading) + 1, 1) ~ /[[:space:]]/) { found = 1; next }
  found && /^## / { exit }
  found { print; if ($0 ~ /[^[:space:]]/) content = 1 }
  END { if (!found || !content) exit 1 }
' "$changelog" || {
  echo "::error::Add non-empty release notes under ## [$version] in CHANGELOG.md." >&2
  exit 1
}
