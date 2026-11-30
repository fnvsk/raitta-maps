#!/usr/bin/env bash
set -euo pipefail

read -r key
key="${key//[$'\r\n\t ']/}"
if [[ ! "$key" =~ ^[A-Za-z0-9:-]{20,100}$ ]]; then
  echo "This does not look like a DeepL key" >&2
  exit 1
fi
if [[ "$key" != *:fx ]]; then
  echo "Only DeepL API Free keys (ending in :fx) are supported here" >&2
  exit 1
fi
umask 077
printf 'proxy_set_header Authorization "DeepL-Auth-Key %s";\n' "$key" > /etc/nginx/raitta-deepl.conf
echo 'RAITTA_DEEPL=1' > /etc/raitta-search.env
if ! nginx -t 2>/tmp/raitta-nginx-test; then
  cat /tmp/raitta-nginx-test
  echo '# proxy_set_header Authorization "DeepL-Auth-Key …";' > /etc/nginx/raitta-deepl.conf
  exit 1
fi
systemctl reload nginx
systemctl restart raitta-search
sleep 4
curl -fsS -X POST http://127.0.0.1:8003/translate -H 'Content-Type: application/json' -d '{"text":"Kiertotie on opastettu Hervannan valtaväylän kautta.","from":"fi","to":"ru"}'
echo
