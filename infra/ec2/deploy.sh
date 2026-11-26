#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.."
compose=(docker compose --env-file .env.ec2 -f compose.ec2.yaml --profile migration)

if [[ ! -s infra/ec2/certs/rds-ca.pem ]]; then
  printf 'Missing RDS CA bundle at infra/ec2/certs/rds-ca.pem\n' >&2
  exit 1
fi

exec 9>.ec2-deploy.lock
flock -n 9 || { printf 'A deployment is already running.\n' >&2; exit 1; }

"${compose[@]}" config --quiet
"${compose[@]}" pull proxy api worker migrate
"${compose[@]}" run --rm --no-deps migrate
"${compose[@]}" up -d --wait --wait-timeout 180 api worker proxy
"${compose[@]}" ps api worker proxy

portal_domain=$("${compose[@]}" exec -T proxy printenv PORTAL_DOMAIN)
curl --fail --silent --show-error --retry 12 --retry-all-errors --retry-delay 5 --max-time 10 \
  --resolve "${portal_domain}:443:127.0.0.1" "https://${portal_domain}/v1/health"
printf '\n'
