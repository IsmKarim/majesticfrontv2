#!/usr/bin/env bash
# Point `current` at the previous release and reload. No rebuild.
#
#   deploy/rollback.sh                      # the release before the live one
#   deploy/rollback.sh 20261101120000-abc   # a specific release folder
set -euo pipefail

APP_DIR="${APP_DIR:-/srv/majestickeys-front}"
PORT="${PORT:-3001}"
# ecosystem.config.cjs reads both when pm2 parses it.
export APP_DIR PORT

# Shares deploy.sh's lock: a rollback must not flip `current` mid-deploy.
exec 9>"$APP_DIR/.deploy.lock"
if ! flock -n 9; then
  echo "… a deploy is running; waiting for it"
  flock -w 1800 9 || { echo "✖ gave up waiting for the deploy lock" >&2; exit 1; }
fi
LIVE="$(basename "$(readlink -f "$APP_DIR/current")")"

if [ $# -ge 1 ]; then
  TARGET="$1"
else
  # Release ids sort by time; take the newest one older than the live one.
  TARGET="$(ls -1 "$APP_DIR/releases" | sort | awk -v live="$LIVE" '$0 < live' | tail -n 1)"
fi

if [ -z "$TARGET" ] || [ ! -d "$APP_DIR/releases/$TARGET" ]; then
  echo "✖ no release to roll back to (live: $LIVE)" >&2
  ls -1 "$APP_DIR/releases" >&2
  exit 1
fi

echo "↩ $LIVE → $TARGET"
ln -sfn "$APP_DIR/releases/$TARGET" "$APP_DIR/current.tmp"
mv -Tf "$APP_DIR/current.tmp" "$APP_DIR/current"
pm2 startOrReload "$APP_DIR/current/ecosystem.config.cjs" --update-env 9>&-
pm2 save 9>&-
echo "✓ live: $TARGET"
