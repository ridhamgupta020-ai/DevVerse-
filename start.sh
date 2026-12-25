#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
command -v python3 >/dev/null || { echo "Install Python 3 first." >&2; exit 1; }
echo "NsJail must be installed and configured before code execution. Missing sandbox means fail-closed mode." >&2
exec python3 server.py "$@"
