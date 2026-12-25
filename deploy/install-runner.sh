#!/usr/bin/env bash
set -euo pipefail
if [[ "$(uname -s)" != Linux ]]; then echo "The execution server must be Linux." >&2; exit 1; fi
if [[ "$(id -u)" != 0 ]]; then echo "Run this installer as root on a dedicated Linux VPS." >&2; exit 1; fi
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y python3 gcc g++ default-jdk-headless python3 nodejs nsjail nginx ufw
install -d -o root -g root -m 0755 /opt/devverse
cp -a . /opt/devverse/source
cat >/etc/systemd/system/devverse.service <<'UNIT'
[Unit]
Description=DevVerse API
After=network.target
[Service]
Type=simple
WorkingDirectory=/opt/devverse/source
Environment=DEVVERSE_NSJAIL=/usr/bin/nsjail
ExecStart=/usr/bin/python3 server.py --host 127.0.0.1 --port 8080
Restart=on-failure
User=root
NoNewPrivileges=true
ProtectHome=true
ProtectSystem=full
PrivateTmp=true
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now devverse
printf 'Installed service. Review NsJail at /etc/nsjail.cfg semantics and configure nginx TLS/auth/rate limits before public exposure.\n'
