#!/usr/bin/env bash
# Writes the Nginx site for one domain to stdout, from the templates in deploy/nginx.
# Usage: deploy/scripts/render-nginx.sh <domain> <app-port> [--www] [--bootstrap]
#   --www        also answer www.<domain> and redirect it (only for a bare domain)
#   --bootstrap  the port-80-only file used before the first certificate exists
# Example: deploy/scripts/render-nginx.sh shop.example.com 3200 > /tmp/gulshan-home.conf
set -euo pipefail
NGINX_DIR="$(cd "$(dirname "$0")/../nginx" && pwd)"

DOMAIN="${1:-}"
PORT="${2:-}"
shift 2 2>/dev/null || true
WWW=0
BOOTSTRAP=0
for arg in "$@"; do
  case "$arg" in
    --www) WWW=1 ;;
    --bootstrap) BOOTSTRAP=1 ;;
    *)
      echo "unknown option $arg" >&2
      exit 2
      ;;
  esac
done
[[ "$DOMAIN" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] || {
  echo "usage: render-nginx.sh <domain> <app-port> [--www] [--bootstrap] (domain in lower case)" >&2
  exit 2
}
[[ "$PORT" =~ ^[0-9]{4,5}$ ]] || {
  echo "app port must be a number like 3200" >&2
  exit 2
}

if ((BOOTSTRAP)); then TEMPLATE="$NGINX_DIR/gulshan-home-bootstrap.conf"; else TEMPLATE="$NGINX_DIR/gulshan-home.conf"; fi
if ((WWW)); then
  sed -e '/^# BEGIN www/d' -e '/^# END www/d' "$TEMPLATE"
else
  # Drop the www redirect block and the www name on the other servers.
  sed -e '/^# BEGIN www/,/^# END www/d' -e 's/ www\.example\.com;/;/' "$TEMPLATE"
fi | sed -e "s/127\.0\.0\.1:3000;/127.0.0.1:$PORT;/" -e "s/example\.com/$DOMAIN/g"
