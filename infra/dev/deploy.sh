#!/usr/bin/env bash
# Pull deploy of the dev stand. smartbet-deploy.timer runs it every minute as the deploy user.
# When the images tagged "dev" in GHCR change, it pulls them, runs migrations, restarts what
# changed and waits for the health checks; if they fail it goes back to the previous release.
# Migrations are not reverted: a release that migrated and then failed stays migrated. A migration
# that fails halfway also fails the rollback's migrate; the old containers then keep running.
# The worker has no health check: a worker that keeps crashing does not trigger a rollback.
set -euo pipefail

# Overridable only to try the script against a local registry.
APP_DIR=${APP_DIR:-/opt/smartbet}
REPO=${IMAGE_REPO:-ghcr.io/smart-bet1/smart-bet}
export IMAGE_REPO=$REPO
IMAGES=(server migrate web admin)
STATE_DIR="$APP_DIR/state"

cd "$APP_DIR"
mkdir -p "$STATE_DIR"
# One deploy at a time: a slow one may still run when the timer fires again. sync.sh takes it too.
exec 9>"$STATE_DIR/lock"
flock --nonblock 9 || exit 0

log() { echo "deploy: $*"; }

# Runs compose on the release given as sha-<commit>.
compose_at() {
  local tag=$1
  shift
  printf 'IMAGE_TAG=%s\n' "$tag" >"$STATE_DIR/release.env.next"
  docker compose --env-file .env --env-file "$STATE_DIR/release.env.next" "$@"
}

# Digests of the registry's current "dev" manifests: cheap to read, no layer is downloaded.
registry_digests() {
  local image
  for image in "${IMAGES[@]}"; do
    docker buildx imagetools inspect --raw "$REPO/$image:dev" | sha256sum || return 1
  done | sha256sum | cut -d' ' -f1
}

if ! seen_now=$(registry_digests); then
  log "cannot read the registry (is the deploy user logged in to ghcr.io?); next try in a minute"
  exit 0
fi
[[ "$seen_now" == "$(cat "$STATE_DIR/seen" 2>/dev/null || true)" ]] && exit 0

for image in "${IMAGES[@]}"; do
  if ! docker pull --quiet "$REPO/$image:dev" >/dev/null; then
    log "cannot pull $image; next try in a minute"
    exit 0
  fi
done

# The commit each image was built from. CI moves the four "dev" tags one after another, so a pull
# in between gets a mix; the next run sees the tags moved again and pulls the full set.
revisions=$(for image in "${IMAGES[@]}"; do
  docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' \
    "$REPO/$image:dev"
done | sort -u)
if [[ $(wc -l <<<"$revisions") -ne 1 || -z "$revisions" ]]; then
  log "the dev images come from different commits; waiting for CI to finish tagging"
  exit 0
fi
want="sha-$revisions"
deployed=$(cat "$STATE_DIR/deployed" 2>/dev/null || true)
# sync.sh asks for a deploy of the same release when compose.yml or the Caddyfile changed.
if [[ "$want" == "$deployed" && ! -e "$STATE_DIR/force" ]]; then
  echo "$seen_now" >"$STATE_DIR/seen"
  exit 0
fi
rm -f "$STATE_DIR/force"

log "deploying $want (was ${deployed:-nothing})"
# The local sha- tag pins this release, so a later "dev" cannot change what runs or what we roll
# back to.
for image in "${IMAGES[@]}"; do
  docker tag "$REPO/$image:dev" "$REPO/$image:$want"
done

if compose_at "$want" up --detach --wait --wait-timeout 300 --remove-orphans; then
  mv "$STATE_DIR/release.env.next" release.env
  echo "$want" >"$STATE_DIR/deployed"
  echo "$seen_now" >"$STATE_DIR/seen"
  if [[ -n "$deployed" && "$deployed" != "$want" ]]; then echo "$deployed" >"$STATE_DIR/previous"; fi
  # Keep two releases on disk: this one and the one before.
  keep_previous=$(cat "$STATE_DIR/previous" 2>/dev/null || true)
  docker image ls --format '{{.Repository}}:{{.Tag}}' "$REPO/*" | while read -r ref; do
    case "${ref##*:}" in
      dev | "$want" | "$keep_previous" | "<none>") ;;
      *) docker image rm "$ref" >/dev/null || true ;;
    esac
  done
  docker image prune --force >/dev/null
  log "$want is up"
  exit 0
fi

# Not retried until CI publishes a newer commit.
echo "$seen_now" >"$STATE_DIR/seen"
log "$want failed its health checks"
compose_at "$want" ps --all || true
if [[ -z "$deployed" || "$deployed" == "$want" ]]; then
  log "no other release to go back to"
  exit 1
fi
if compose_at "$deployed" up --detach --wait --wait-timeout 300 --remove-orphans; then
  mv "$STATE_DIR/release.env.next" release.env
  log "back on $deployed"
else
  log "$deployed did not come up either"
fi
exit 1
