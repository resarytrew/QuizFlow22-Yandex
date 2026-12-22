#!/usr/bin/env bash
set -euo pipefail
# Uses the same verified artifacts and credentials as the GitHub release.
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
exec node "$root/deploy/api-release.mjs" gateway "$@"
