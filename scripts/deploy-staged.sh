#!/usr/bin/env bash
# Reproducible Staged Deployment & Rollback Script for HOTTN VPS (CloudPanel + PM2)
# Usage:
#   From local clean Git repo (recommended single founder command):
#     bash scripts/deploy-staged.sh remote-deploy hottn@138.252.201.176
#   On VPS directly (with DEPLOY_COMMIT_SHA set):
#     DEPLOY_COMMIT_SHA=<40-char-sha> bash scripts/deploy-staged.sh deploy
#     bash scripts/deploy-staged.sh rollback
set -euo pipefail

APP_ROOT="/home/hottn/htdocs/hottn.com"
RELEASES_DIR="${APP_ROOT}/releases"
SHARED_DIR="${APP_ROOT}/shared"
SHARED_ENV="${APP_ROOT}/.env.local"
CURRENT_LINK="${APP_ROOT}/current"
PM2_NAME="hottn-lms"
HEALTH_URL="http://127.0.0.1:3010/api/health"
KEEP_RELEASES=3

action="${1:-deploy}"

if [ "$action" = "remote-deploy" ]; then
  TARGET_HOST="${2:-hottn@138.252.201.176}"
  if [ -n "$(git status --porcelain)" ]; then
    echo "ERROR: Dirty working tree detected. Commit or stash changes before production deploy." >&2
    exit 1
  fi
  FULL_SHA="$(git rev-parse HEAD)"
  echo "Verified clean commit: ${FULL_SHA}"
  echo "Running mandatory local TypeScript check..."
  ./node_modules/.bin/tsc -p tsconfig.app.json --noEmit
  echo "Syncing source to ${TARGET_HOST}:${APP_ROOT}/..."
  rsync -avz --exclude node_modules --exclude .next --exclude .git --exclude '.env*' --exclude releases --exclude current --exclude shared . "${TARGET_HOST}:${APP_ROOT}/"
  echo "Executing staged build and switch on ${TARGET_HOST}..."
  ssh "$TARGET_HOST" "cd ${APP_ROOT} && DEPLOY_COMMIT_SHA=${FULL_SHA} bash scripts/deploy-staged.sh deploy"
  exit 0
fi

if [ "$action" = "rollback" ]; then
  prev_release=$(ls -1dt "${RELEASES_DIR}"/* 2>/dev/null | sed -n '2p' || true)
  if [ -z "$prev_release" ]; then
    echo "ERROR: No previous release found in ${RELEASES_DIR}" >&2
    exit 1
  fi
  echo "Rolling back to: ${prev_release}"
  ln -sfn "$prev_release" "${CURRENT_LINK}"
  cd "$CURRENT_LINK"
  pm2 reload "$PM2_NAME" || (pm2 delete "$PM2_NAME" || true && pm2 start ecosystem.config.cjs)
  pm2 save
  curl -sf "$HEALTH_URL"
  echo ""
  echo "Rollback verified."
  exit 0
fi

if [ -z "${DEPLOY_COMMIT_SHA:-}" ]; then
  echo "ERROR: DEPLOY_COMMIT_SHA (40-char Git SHA) is required for staged production builds." >&2
  exit 1
fi

RELEASE_ID="$(date -u +%Y%m%dT%H%M%SZ)-${DEPLOY_COMMIT_SHA:0:8}"
RELEASE_DIR="${RELEASES_DIR}/${RELEASE_ID}"
mkdir -p "$RELEASE_DIR" "$SHARED_DIR"

echo "Staging release ${RELEASE_ID} in ${RELEASE_DIR}..."
rsync -a --exclude node_modules --exclude .next --exclude releases --exclude current --exclude shared "${APP_ROOT}/" "${RELEASE_DIR}/"
[ -f "$SHARED_ENV" ] && ln -sfn "$SHARED_ENV" "${RELEASE_DIR}/.env.local"
[ -d "${SHARED_DIR}/uploads" ] && ln -sfn "${SHARED_DIR}/uploads" "${RELEASE_DIR}/public/uploads"

cd "$RELEASE_DIR"
npm ci
STRICT_BUILD_META=1 DEPLOY_COMMIT_SHA="${DEPLOY_COMMIT_SHA}" npm run build

# Verify compiled build-meta.json matches intended commit
if ! grep -q "\"commitSha\": \"${DEPLOY_COMMIT_SHA}\"" "${RELEASE_DIR}/lib/build/build-meta.json"; then
  echo "ERROR: build-meta.json commitSha does not match ${DEPLOY_COMMIT_SHA}" >&2
  exit 1
fi

echo "Switching current symlink to ${RELEASE_DIR}..."
ln -sfn "$RELEASE_DIR" "${CURRENT_LINK}"
cd "$CURRENT_LINK"
pm2 reload "$PM2_NAME" || (pm2 delete "$PM2_NAME" || true && pm2 start ecosystem.config.cjs)
pm2 save

sleep 2
HEALTH_JSON="$(curl -sf "$HEALTH_URL" || true)"
if [ -z "$HEALTH_JSON" ] || ! echo "$HEALTH_JSON" | grep -q "\"commitSha\":\"${DEPLOY_COMMIT_SHA}\""; then
  echo "Post-switch health verification failed (${HEALTH_JSON})! Rolling back..." >&2
  bash "$0" rollback
  exit 1
fi

ls -1dt "${RELEASES_DIR}"/* | tail -n +"$((KEEP_RELEASES + 1))" | xargs -r rm -rf
echo "Staged deployment ${RELEASE_ID} verified: ${HEALTH_JSON}"
