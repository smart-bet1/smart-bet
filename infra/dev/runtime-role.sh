#!/usr/bin/env bash
# Creates or updates api and worker's runtime role on the dev server from infra/db/runtime-role.sql,
# with APP_DB_PASSWORD and COLLECTOR_DB_ROLE from /opt/smartbet/.env (env.example). Safe to rerun:
#   infra/dev/runtime-role.sh root@<server>
# The worker must have started once before (it creates pg-boss's schema). Then set
# APP_DATABASE_URL in .env and run sync.sh, so the next deploy switches api and worker to the role.
set -euo pipefail

host=${1:?usage: infra/dev/runtime-role.sh root@<server>}
sql="$(dirname "$0")/../db/runtime-role.sql"

# The password goes in on stdin, not on a command line that `ps` would show.
ssh "$host" 'set -euo pipefail
  cd /opt/smartbet
  password=$(sed -n "s/^APP_DB_PASSWORD=//p" .env)
  collector=$(sed -n "s/^COLLECTOR_DB_ROLE=//p" .env)
  [[ "$password" =~ ^[0-9a-f]{32,}$ ]] || { echo "set APP_DB_PASSWORD (openssl rand -hex 24) in .env" >&2; exit 1; }
  {
    printf "\\\\set app_password %s\n" "$password"
    if [ -n "$collector" ]; then printf "\\\\set collector_role %s\n" "$collector"; fi
    cat
  } | docker exec -i smartbet-postgres-1 psql -U smartbet -d smartbet -v ON_ERROR_STOP=1 -f -' <"$sql"
