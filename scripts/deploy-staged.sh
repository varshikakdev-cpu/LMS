#!/usr/bin/env bash
# Reproducible Staged Deployment & Rollback Script for HOTTN VPS (CloudPanel + PM2)
# Usage:
#   Deploy:   bash scripts/deploy-staged.sh deploy
#   Rollback: bash scripts/deploy-staged.sh rollback
set -euo pipefail

APP_ROOT="/home/hottn/htdocs/hottn.com"
RELEASES_DIR="${APP_ROOT}/releases"
SHARED_ENV="${APP_ROOT}/.env.local"
CURRENT_LINK="${APP_ROOT}/current"
PM2_NAME="hottn-lms"
HEALTH_URL="http://127.0.0.1:3010/api/health"
KEEP_RELEASES=3

action="${1:-deploy}"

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

RELEASE_ID="$(date -u +%Y%m%dT%H%M%SZ)"
RELEASE_DIR="${RELEASES_DIR}/${RELEASE_ID}"
mkdir -p "$RELEASE_DIR"

echo "Staging release in ${RELEASE_DIR}..."
rsync -a --exclude node_modules --exclude .next --exclude releases --exclude current "${APP_ROOT}/" "${RELEASE_DIR}/"
[ -f "$SHARED_ENV" ] && ln -sfn "$SHARED_ENV" "${RELEASE_DIR}/.env.local"

cd "$RELEASE_DIR"
npm ci --omit=dev=false
npm run build

echo "Switching current symlink to ${RELEASE_DIR}..."
ln -sfn "$RELEASE_DIR" "${CURRENT_LINK}"
cd "$CURRENT_LINK"
pm2 reload "$PM2_NAME" || (pm2 delete "$PM2_NAME" || true && pm2 start ecosystem.config.cjs)
pm2 save

sleep 2
if ! curl -sf "$HEALTH_URL"; then
  echo "Health check failed! Rolling back..." >&2
  bash "$0" rollback
  exit 1
fi

# Prune old releases beyond KEEP_RELEASES
ls -1dt "${RELEASES_DIR}"/* | tail -n +"$((KEEP_RELEASES + 1))" | xargs -r rm -rf
echo ""
echo "Staged deployment ${RELEASE_ID} verified."
