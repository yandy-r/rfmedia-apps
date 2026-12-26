#!/bin/sh
# Runs as www-data on every Nextcloud container start (image hook: before-starting).
# Applies the settings that have no environment variable in the official image. Idempotent.
set -eu

occ() {
  php /var/www/html/occ --no-interaction "$@"
}

status="$(occ status --output=json)"
case "$status" in
  *'"installed":true'*) ;;
  *)
    echo "Nextcloud is not installed yet; skipping configuration."
    exit 0
    ;;
esac
# App commands are unavailable in maintenance mode, and a failing hook stops the container.
case "$status" in
  *'"maintenance":true'*)
    echo "Nextcloud is in maintenance mode; skipping configuration."
    exit 0
    ;;
esac

# Background jobs are run by the nextcloud-cron container.
occ background:cron
# Start the daily heavy jobs at 06:00 UTC.
occ config:system:set maintenance_window_start --type=integer --value=6
occ db:add-missing-indices

if [ -z "${NEXTCLOUD_OIDC_CLIENT_ID:-}" ]; then
  echo "NEXTCLOUD_OIDC_CLIENT_ID is not set; skipping OIDC configuration."
  exit 0
fi

# From here on, a problem must only cost OIDC login. A failing hook stops the container, which would
# also take down local login and file sync.
skip_oidc() {
  echo "WARNING: $1; OIDC login may be unavailable. Fix the cause and restart Nextcloud." >&2
  exit 0
}

if [ -z "${NEXTCLOUD_OIDC_CLIENT_SECRET:-}" ] || [ -z "${NEXTCLOUD_OIDC_DISCOVERY_URI:-}" ] ||
  [ -z "${NEXTCLOUD_OIDC_SCOPE:-}" ]; then
  skip_oidc "NEXTCLOUD_OIDC_CLIENT_SECRET, _DISCOVERY_URI and _SCOPE must all be set"
fi

if ! occ app:getpath user_oidc >/dev/null 2>&1; then
  occ app:install user_oidc || skip_oidc "could not install user_oidc"
fi
occ app:enable user_oidc || skip_oidc "could not enable user_oidc"

# Authentik resolves to a tailnet address, which Nextcloud's SSRF protection blocks by default.
# This disables that protection server-wide (accepted risk). user_oidc 8.13.0 has no narrower option;
# once a release reads `user_oidc httpclient.allowlocal`, use that and set this back to false.
# See docs/services/nextcloud-setup.md.
occ config:system:set allow_local_remote_servers --type=boolean --value=true

# user_id is Authentik's immutable user UUID. Do not map it to a username or email: Authentik users
# may be able to change those, which would let them take over another Nextcloud account.
occ user_oidc:provider authentik \
  --clientid="$NEXTCLOUD_OIDC_CLIENT_ID" \
  --clientsecret="$NEXTCLOUD_OIDC_CLIENT_SECRET" \
  --discoveryuri="$NEXTCLOUD_OIDC_DISCOVERY_URI" \
  --scope="$NEXTCLOUD_OIDC_SCOPE" \
  --unique-uid=0 \
  --mapping-uid=user_id \
  --mapping-display-name=name \
  --mapping-email=email \
  --mapping-quota=quota \
  --mapping-groups=groups \
  --group-provisioning=1 \
  --group-whitelist-regex='/^admin$/' ||
  skip_oidc "could not configure the Authentik provider"
