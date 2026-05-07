#!/usr/bin/env bash
# deploy-spa.sh — Build and deploy the React SPA to S3 + CloudFront
#
# Usage:
#   ./infra/scripts/deploy-spa.sh [APP_NAME] [ENVIRONMENT]
#
# Parameters (positional, both optional):
#   APP_NAME     Application name prefix used in CloudFormation stack names.
#                Defaults to "aws3tier".
#   ENVIRONMENT  Deployment environment (e.g. dev, staging, prod).
#                Defaults to "dev".
#
# Prerequisites:
#   - AWS CLI v2 configured with credentials that have:
#       s3:PutObject, s3:DeleteObject, s3:ListBucket on the SPA bucket
#       cloudfront:CreateInvalidation on the distribution
#       cloudformation:DescribeStacks on the CDN stack
#   - Node.js 20 and npm installed
#   - The CDN CloudFormation stack must already be deployed

set -euo pipefail

# ---------------------------------------------------------------------------
# Parameters
# ---------------------------------------------------------------------------

APP_NAME="${1:-aws3tier}"
ENVIRONMENT="${2:-dev}"

CDN_STACK_NAME="${APP_NAME}-${ENVIRONMENT}-cdn"
FRONTEND_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../frontend" && pwd)"

echo "==> Deploying SPA"
echo "    App name   : ${APP_NAME}"
echo "    Environment: ${ENVIRONMENT}"
echo "    Stack name : ${CDN_STACK_NAME}"
echo "    Frontend   : ${FRONTEND_DIR}"

# ---------------------------------------------------------------------------
# Step 1: Build the React SPA
# ---------------------------------------------------------------------------

echo ""
echo "==> Building React SPA..."
(cd "${FRONTEND_DIR}" && npm run build)
echo "    Build complete: ${FRONTEND_DIR}/dist"

# ---------------------------------------------------------------------------
# Step 2: Retrieve CloudFormation stack outputs
# ---------------------------------------------------------------------------

echo ""
echo "==> Fetching CloudFormation stack outputs from '${CDN_STACK_NAME}'..."

SPA_BUCKET_NAME="$(aws cloudformation describe-stacks \
  --stack-name "${CDN_STACK_NAME}" \
  --query "Stacks[0].Outputs[?OutputKey=='SpaBucketName'].OutputValue" \
  --output text)"

CLOUDFRONT_DISTRIBUTION_ID="$(aws cloudformation describe-stacks \
  --stack-name "${CDN_STACK_NAME}" \
  --query "Stacks[0].Outputs[?OutputKey=='CloudFrontDistributionId'].OutputValue" \
  --output text)"

CLOUDFRONT_DOMAIN_NAME="$(aws cloudformation describe-stacks \
  --stack-name "${CDN_STACK_NAME}" \
  --query "Stacks[0].Outputs[?OutputKey=='CloudFrontDomainName'].OutputValue" \
  --output text)"

if [[ -z "${SPA_BUCKET_NAME}" ]]; then
  echo "ERROR: Could not retrieve SpaBucketName from stack '${CDN_STACK_NAME}'." >&2
  exit 1
fi

if [[ -z "${CLOUDFRONT_DISTRIBUTION_ID}" ]]; then
  echo "ERROR: Could not retrieve CloudFrontDistributionId from stack '${CDN_STACK_NAME}'." >&2
  exit 1
fi

echo "    S3 bucket          : ${SPA_BUCKET_NAME}"
echo "    CloudFront dist ID : ${CLOUDFRONT_DISTRIBUTION_ID}"
echo "    CloudFront domain  : ${CLOUDFRONT_DOMAIN_NAME}"

# ---------------------------------------------------------------------------
# Step 3: Sync dist/ to the SPA S3 bucket
# ---------------------------------------------------------------------------

echo ""
echo "==> Syncing frontend/dist/ to s3://${SPA_BUCKET_NAME}/ ..."

# Sync all assets with long-lived cache headers, then override index.html
# with no-cache so new deployments are reflected immediately.
aws s3 sync "${FRONTEND_DIR}/dist/" "s3://${SPA_BUCKET_NAME}/" \
  --delete \
  --cache-control "public, max-age=31536000, immutable" \
  --exclude "index.html"

aws s3 cp "${FRONTEND_DIR}/dist/index.html" "s3://${SPA_BUCKET_NAME}/index.html" \
  --cache-control "no-cache, no-store, must-revalidate"

echo "    Sync complete."

# ---------------------------------------------------------------------------
# Step 4: Invalidate the CloudFront distribution
# ---------------------------------------------------------------------------

echo ""
echo "==> Creating CloudFront invalidation for distribution '${CLOUDFRONT_DISTRIBUTION_ID}'..."

INVALIDATION_ID="$(aws cloudfront create-invalidation \
  --distribution-id "${CLOUDFRONT_DISTRIBUTION_ID}" \
  --paths "/*" \
  --query "Invalidation.Id" \
  --output text)"

echo "    Invalidation created: ${INVALIDATION_ID}"

# ---------------------------------------------------------------------------
# Done
# ---------------------------------------------------------------------------

echo ""
echo "==> Deployment complete."
echo "    CloudFront domain: https://${CLOUDFRONT_DOMAIN_NAME}"
