#!/usr/bin/env bash
set -euo pipefail

cd /opt/raitta-search
for file in raitta-search index.bin index.details; do
  if [ -f "$file.new" ]; then mv -f "$file.new" "$file"; fi
done
chmod 755 raitta-search
chmod 644 index.bin index.details
cp raitta-search.service /etc/systemd/system/raitta-search.service
systemctl daemon-reload
systemctl enable raitta-search >/dev/null
systemctl restart raitta-search
for _ in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:8003/search-health >/dev/null 2>&1; then
    curl -fsS http://127.0.0.1:8003/search-health
    echo
    exit 0
  fi
  sleep 1
done
journalctl -u raitta-search -n 30 --no-pager
exit 1
