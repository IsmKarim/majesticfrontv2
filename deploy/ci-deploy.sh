#!/usr/bin/env bash
# The ONLY thing GitHub's deploy key may run. See docs/DEPLOYMENT.md →
# "Automatic deploys".
#
# Installed as a copy at /srv/majestickeys-front/bin/ci-deploy.sh, outside the
# repo: the checkout below rewrites the repo's files, and bash reads a script
# as it runs, so this file must not be one of them. After changing it, copy it
# there again.
#
# Wired in ~novahousing/.ssh/authorized_keys as a forced command:
#
#   restrict,command="/srv/majestickeys-front/bin/ci-deploy.sh" ssh-ed25519 AAAA… github-actions-deploy-majestickeys
#
# so whatever the client asks to run arrives here as $SSH_ORIGINAL_COMMAND,
# and the only thing accepted is a full commit sha that is on origin/master.
set -euo pipefail

APP_DIR="${APP_DIR:-/srv/majestickeys-front}"
SHA="${SSH_ORIGINAL_COMMAND:-}"

if ! [[ "$SHA" =~ ^[0-9a-f]{40}$ ]]; then
  echo "✖ expected a commit sha" >&2
  exit 2
fi

# A non-interactive SSH session does not read .bashrc, so nvm's node, npm and
# pm2 are not on PATH until nvm is loaded here.
export NVM_DIR="$HOME/.nvm"
# shellcheck source=/dev/null
. "$NVM_DIR/nvm.sh"

cd "$APP_DIR/repo"
git fetch --tags --prune origin

if ! git merge-base --is-ancestor "$SHA" origin/master 2>/dev/null; then
  echo "✖ $SHA is not on origin/master" >&2
  exit 2
fi

# The deploy scripts of the release being deployed, not of the last one.
git checkout --quiet --detach "$SHA"
exec bash deploy/deploy.sh "$SHA"
