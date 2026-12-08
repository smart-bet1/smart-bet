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
  # Held from the check to the restart: a deploy in between could create or recreate Caddy.
  # Released before the deploy below, which skips its run while the lock is taken.
  exec 9>state/lock
  flock 9
  caddy_running=
  if docker ps --quiet --filter name=^smartbet-caddy-1\$ | grep -q .; then caddy_running=1; fi
  # Checked before anything is installed: Caddy is restarted below, and a broken file would
  # leave the stand down where a reload kept the old config.
  if [ -n "$caddy_running" ]; then
    out=$(docker exec -i smartbet-caddy-1 caddy validate --adapter caddyfile --config /dev/stdin \
      < incoming/Caddyfile 2>&1) || { echo "$out" >&2; echo "invalid Caddyfile" >&2; exit 1; }
  fi
  install -o deploy -g deploy -m 644 incoming/compose.yml compose.yml
  install -o deploy -g deploy -m 755 incoming/deploy.sh deploy.sh
  install -d -o deploy -g deploy caddy
  install -o deploy -g deploy -m 644 incoming/Caddyfile caddy/Caddyfile
  install -m 644 incoming/smartbet-deploy.service incoming/smartbet-deploy.timer /etc/systemd/system/
  # Makes the next deploy apply compose.yml and .env to the running release.
  rm -f state/seen
  install -o deploy -g deploy -m 644 /dev/null state/force
  rm -rf incoming
  # A restart, not a reload: a reload keeps the open QUIC listener with its old options (0rtt).
  if [ -n "$caddy_running" ]; then docker restart smartbet-caddy-1; fi
  exec 9>&-
  systemctl daemon-reload
  systemctl enable --now smartbet-deploy.timer
  if [ -f .env ]; then systemctl start smartbet-deploy.service; fi
  systemctl --no-pager --lines=20 status smartbet-deploy.service || true'
