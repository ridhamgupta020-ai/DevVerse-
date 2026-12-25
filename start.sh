#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
command -v python3 >/dev/null || { echo "Install Python 3 first."; exit 1; }
command -v docker >/dev/null || { echo "Install and start Docker Desktop or Docker Engine first."; exit 1; }
docker info >/dev/null 2>&1 || { echo "Start Docker and wait until it is ready."; exit 1; }
docker image inspect codeforge-runner:local >/dev/null 2>&1 || docker build -t codeforge-runner:local runner
exec python3 server.py "$@"
