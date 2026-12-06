#!/usr/bin/env bash
# Build and release a git ref on the production server. See docs/DEPLOYMENT.md.
#
#   deploy/deploy.sh            # deploys origin/master
#   deploy/deploy.sh v0.1.0     # a tag
#   deploy/deploy.sh test       # a branch
#
# Builds into a fresh releases/<id> folder, then flips the `current` symlink
# and reloads pm2. If the new build does not answer its health check, the
# symlink is flipped back automatically.
set -euo pipefail

APP_DIR="${APP_DIR:-/srv/majestickeys-front}"
REF="${1:-master}"
KEEP="${KEEP_RELEASES:-5}"
# 3001, not 3000: the NovaHousing back office on the same server holds 3000.
PORT="${PORT:-3001}"
# A page that renders without the catalogue API, so an API outage during a
# deploy does not read as a broken build.
HEALTH_PATH="${HEALTH_PATH:-/about}"
# ecosystem.config.cjs reads both when pm2 parses it.
export APP_DIR PORT

# One deploy or rollback at a time — an automatic one from CI and one started
# by hand wait for each other rather than flipping `current` under each other.
exec 9>"$APP_DIR/.deploy.lock"
if ! flock -n 9; then
  echo "… another deploy or rollback is running; waiting for it"
  flock -w 1800 9 || { echo "✖ gave up waiting for the deploy lock" >&2; exit 1; }
fi
# Every `pm2` call below closes fd 9 (`9>&-`): if pm2's daemon is not running
# yet, pm2 starts it from here, and a daemon that inherited the lock would
# hold it for good — every later deploy would then wait forever.

cd "$APP_DIR/repo"
git fetch --tags --prune origin

# A branch name resolves through origin/; a tag or sha resolves as given.
if git rev-parse --verify --quiet "origin/$REF" >/dev/null; then
  SHA="$(git rev-parse --short=12 "origin/$REF")"
else
  SHA="$(git rev-parse --short=12 "$REF^{commit}")"
fi

ID="$(date -u +%Y%m%d%H%M%S)-$SHA"
RELEASE="$APP_DIR/releases/$ID"
echo "→ release $ID ($REF)"

mkdir -p "$RELEASE" "$APP_DIR/shared/logs"
git archive "$SHA" | tar -x -C "$RELEASE"

# NEXT_PUBLIC_* values are inlined at build time, so they must be present now.
ln -s "$APP_DIR/shared/.env.production.local" "$RELEASE/.env.production.local"

cd "$RELEASE"
# Dev dependencies are needed: the build runs TypeScript.
NODE_ENV=development npm ci --no-audit --no-fund
npm run build

PREVIOUS="$(readlink -f "$APP_DIR/current" 2>/dev/null || true)"

switch_to() {
  ln -sfn "$1" "$APP_DIR/current.tmp"
  mv -Tf "$APP_DIR/current.tmp" "$APP_DIR/current"
  pm2 startOrReload "$APP_DIR/current/ecosystem.config.cjs" --update-env 9>&-
}

switch_to "$RELEASE"

echo "→ health check"
healthy=false
for _ in $(seq 1 20); do
  if curl -fsS -o /dev/null "http://127.0.0.1:$PORT$HEALTH_PATH"; then
    healthy=true
    break
  fi
  sleep 1
done

if [ "$healthy" != true ]; then
  echo "✖ new release did not answer on :$PORT" >&2
  if [ -n "$PREVIOUS" ]; then
    echo "↩ rolling back to $(basename "$PREVIOUS")" >&2
    switch_to "$PREVIOUS"
  fi
  exit 1
fi

pm2 save 9>&-
echo "✓ live: $ID"

# Keep the newest $KEEP releases for rollback; never delete the live one.
cd "$APP_DIR/releases"
ls -1t | tail -n +"$((KEEP + 1))" | while read -r old; do
  [ "$APP_DIR/releases/$old" = "$(readlink -f "$APP_DIR/current")" ] && continue
  rm -rf -- "$old"
done
