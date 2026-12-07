#!/usr/bin/env bash
# Copies the dev stand's files to the server and applies them. Images deploy themselves; these
# files do not, so run this after changing anything in infra/dev (bootstrap.sh aside):
#   infra/dev/sync.sh root@<server>
# Once per server, before the first deploy: fill in /opt/smartbet/.env (env.example), and log the
# deploy user in to GHCR with a GitHub classic token that has only read:packages (the repository
# and its images are private). Docker keeps it in ~deploy/.docker/config.json:
#   ssh deploy@<server> 'docker login ghcr.io -u <github-user> --password-stdin'
set -euo pipefail

host=${1:?usage: infra/dev/sync.sh root@<server>}
dir=$(dirname "$0")

# Staged first and moved in under the deploy lock: a running deploy.sh never sees a half-copied file.
ssh "$host" 'install -d -o deploy -g deploy /opt/smartbet/state /opt/smartbet/incoming'
scp -q "$dir/compose.yml" "$dir/caddy/Caddyfile" "$dir/deploy.sh" \
  "$dir/smartbet-deploy.service" "$dir/smartbet-deploy.timer" "$host:/opt/smartbet/incoming/"
ssh "$host" 'set -e
  cd /opt/smartbet
  # Created by deploy before root locks it, or deploy.sh could not open it.
  [ -e state/lock ] || install -o deploy -g deploy -m 644 /dev/null state/lock
  [ ! -f .env ] || { chown deploy:deploy .env; chmod 600 .env; }
  flock state/lock sh -c "
    install -o deploy -g deploy -m 644 incoming/compose.yml compose.yml
    install -o deploy -g deploy -m 755 incoming/deploy.sh deploy.sh
    install -d -o deploy -g deploy caddy
    install -o deploy -g deploy -m 644 incoming/Caddyfile caddy/Caddyfile
    install -m 644 incoming/smartbet-deploy.service incoming/smartbet-deploy.timer /etc/systemd/system/
    # Makes the next deploy apply compose.yml and .env to the running release.
    rm -f state/seen
    install -o deploy -g deploy -m 644 /dev/null state/force
  "
  rm -rf incoming
  # Caddy reads its file only at start or on reload.
  if docker ps --quiet --filter name=^smartbet-caddy-1\$ | grep -q .; then
    docker exec smartbet-caddy-1 caddy reload --config /etc/caddy/Caddyfile
  fi
  systemctl daemon-reload
  systemctl enable --now smartbet-deploy.timer
  if [ -f .env ]; then systemctl start smartbet-deploy.service; fi
  systemctl --no-pager --lines=20 status smartbet-deploy.service || true'
