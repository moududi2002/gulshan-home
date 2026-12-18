#!/usr/bin/env bash
# Checks a server before the first deploy (and any time after). Prints what is missing;
# never prints secret values.
# shellcheck disable=SC2015 # ok() always succeeds, so "a && ok || bad" is safe here
# Usage: deploy/scripts/preflight.sh
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/lib.sh"
set +e
FAIL=0
ok() { printf '  ok   %s\n' "$*"; }
bad() {
  printf '  FAIL %s\n' "$*"
  FAIL=1
}
check_cmd() { command -v "$1" >/dev/null && ok "$1 ($($1 --version 2>&1 | head -n1))" || bad "$1 not installed"; }

echo "Tools"
check_cmd node
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)' || bad "node 24 or newer needed"
check_cmd pnpm
check_cmd pm2
check_cmd nginx
check_cmd psql
check_cmd pg_dump
check_cmd age
check_cmd curl

echo "Environment files"
for f in app.env migrate.env backup.env; do
  p="$GH_ETC/$f"
  if [[ ! -f "$p" ]]; then
    bad "$p missing"
    continue
  fi
  mode="$(stat -c '%a' "$p")"
  [[ "$mode" =~ ^[0-6][04]0$ ]] && ok "$p (mode $mode)" || bad "$p is readable by others (mode $mode): chmod 640"
done

if [[ -r "$GH_ETC/app.env" ]]; then
  echo "Required settings in app.env"
  if ! (
    load_env "$GH_ETC/app.env"
    for k in DATABASE_URL NEXT_PUBLIC_SITE_URL OTP_PEPPER TOTP_ENC_KEY; do
      [[ -n "${!k:-}" ]] && ok "$k is set" || bad "$k is empty"
    done
    [[ "${NODE_ENV:-}" == "production" ]] && ok "NODE_ENV=production" || bad "NODE_ENV must be production"
    [[ "${TRUST_PROXY:-}" == "true" ]] && ok "TRUST_PROXY=true" || bad "TRUST_PROXY must be true behind Nginx"
    [[ "${NEXT_PUBLIC_SITE_URL:-}" == https://* ]] && ok "site URL is https" || bad "NEXT_PUBLIC_SITE_URL must start with https://"
    [[ "${DEV_OTP_LOG:-false}" == "false" ]] && ok "DEV_OTP_LOG off" || bad "DEV_OTP_LOG must be false"
    [[ "${PAYSTATION_MODE:-}" != "sandbox" ]] && ok "PayStation not in sandbox" || bad "PAYSTATION_MODE=sandbox is refused in production"
    [[ "${SMS_PROVIDER:-none}" == "zend" ]] && ok "SMS_PROVIDER=zend" || bad "SMS_PROVIDER is not zend: customers cannot sign in"
    [[ "${DATABASE_URL:-}" == *gh_app* ]] && ok "app uses the gh_app role" || bad "DATABASE_URL should use the least-privilege gh_app role"
    exit "$FAIL"
  ); then FAIL=1; fi
fi

echo "Services"
nginx -t >/dev/null 2>&1 && ok "nginx config valid" || bad "nginx -t fails"
if curl -fsS --max-time 5 "$GH_HEALTH_URL" >/dev/null 2>&1; then ok "app healthy at $GH_HEALTH_URL"; else printf '  --   app not running yet (fine before the first deploy)\n'; fi

echo
[[ $FAIL -eq 0 ]] && echo "Preflight passed." || echo "Preflight found problems (see FAIL lines)."
exit $FAIL
