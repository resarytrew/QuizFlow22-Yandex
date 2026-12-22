#!/usr/bin/env bash
# Deploy QuizFlow22 build to Yandex Object Storage.
#
# Requirements:
#   - aws CLI (configured separately or via AWS_* env vars)
#   - yc CLI (optional, only for CDN cache invalidation)
#   - .env file with YC_BUCKET, YC_S3_ENDPOINT (and optional YC_CDN_RESOURCE_ID)
#
# Usage:
#   ./deploy/deploy.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

cd "$PROJECT_ROOT"

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

: "${YC_BUCKET:?YC_BUCKET is not set. Add it to .env or export it.}"
: "${YC_S3_ENDPOINT:=https://storage.yandexcloud.net}"
: "${AWS_ACCESS_KEY_ID:?AWS_ACCESS_KEY_ID is not set (Yandex static access key).}"
: "${AWS_SECRET_ACCESS_KEY:?AWS_SECRET_ACCESS_KEY is not set (Yandex static secret key).}"

echo "==> Installing dependencies"
npm ci

echo "==> Building production bundle"
npm run build

DIST_DIR="$PROJECT_ROOT/dist"
if [ ! -d "$DIST_DIR" ]; then
  echo "Error: $DIST_DIR not found. Build step failed." >&2
  exit 1
fi

echo "==> Publishing versioned assets, documents and pages"
export YC_BUCKET YC_S3_ENDPOINT
node deploy/static-files.mjs

echo "==> Applying website configuration"
aws --endpoint-url="$YC_S3_ENDPOINT" s3api put-bucket-website \
  --bucket "$YC_BUCKET" \
  --website-configuration "file://$SCRIPT_DIR/yandex-cloud/website-config.json"

echo "==> Applying CORS configuration"
aws --endpoint-url="$YC_S3_ENDPOINT" s3api put-bucket-cors \
  --bucket "$YC_BUCKET" \
  --cors-configuration "file://$SCRIPT_DIR/yandex-cloud/cors-config.json"

MEDIA_BUCKET="${S3_BUCKET:-}"
if [ -z "$MEDIA_BUCKET" ] || [ "$MEDIA_BUCKET" = "potok-quiz-assets" ]; then
  MEDIA_BUCKET="$YC_BUCKET"
fi

if [ -n "$MEDIA_BUCKET" ]; then
  echo "==> Applying media bucket CORS configuration"
  aws --endpoint-url="$YC_S3_ENDPOINT" s3api put-bucket-cors \
    --bucket "$MEDIA_BUCKET" \
    --cors-configuration "file://$SCRIPT_DIR/yandex-cloud/assets-cors-config.json"
fi

if [ -n "${YC_CDN_RESOURCE_ID:-}" ] && command -v yc >/dev/null 2>&1; then
  echo "==> Purging Yandex CDN cache for resource $YC_CDN_RESOURCE_ID"
  yc cdn cache purge --resource-id "$YC_CDN_RESOURCE_ID" --path '/*'
fi

echo "==> Done. Site URL: https://$YC_BUCKET.website.yandexcloud.net"
