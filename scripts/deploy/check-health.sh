#!/usr/bin/env bash
set -euo pipefail

api_url=${1:?API URL is required}
expected_sha=${2:?Commit SHA is required}

curl_args=(--fail --silent --show-error --max-time 10)
if [[ -n "${VERCEL_AUTOMATION_BYPASS_SECRET:-}" ]]; then
  curl_args+=(--header "x-vercel-protection-bypass: ${VERCEL_AUTOMATION_BYPASS_SECRET}")
fi

for attempt in $(seq 1 30); do
  if body=$(curl "${curl_args[@]}" "${api_url%/}/health") &&
    jq -e --arg sha "$expected_sha" \
      '.status == "ok" and .database == "reachable" and .commit_sha == $sha' \
      <<<"$body" >/dev/null; then
    echo "Healthy deployment matches $expected_sha."
    exit 0
  fi
  echo "Deployment not healthy or not at $expected_sha (attempt $attempt/30)."
  sleep 10
done
echo "::error::Deployment did not become healthy at the expected commit."
exit 1
