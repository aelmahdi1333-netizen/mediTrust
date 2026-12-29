# mediTrust — M13 Operations Runbook (Provenance, Rollback, Restore Drill, Monitoring)

## 1. Deployment Provenance
Every deployment to EC2 preview (`/home/ubuntu/meditrust-preview`) records:
- Live API response: `GET https://51.21.160.175/v1/health` returns `{"status":"ok","commitSha":"<short-sha>"}`.
  - **Important:** Always quote `COMMIT_SHA: '<short-sha>'` in `.env.preview-current.yaml` so hex SHAs such as `718e094` are not parsed as YAML scientific-notation floats.
- Append-only log on EC2: `/home/ubuntu/meditrust-preview/deployments.log`
  - Format: `<UTC-ISO> | commit=<sha> | branch=<branch> | prev=<prev-sha> | actor=<actor> | backup=<path> | sha256=<hash>`
- Pre-deploy PostgreSQL backup: `backups/before-<sha>-<UTC-ISO>.sql.gz` with recorded SHA-256.

## 2. Rollback Procedure (Safe & Deterministic)
1. Identify the target previous image tag in `deployments.log` or `sudo docker images meditrust-local` (e.g., `meditrust-local:v2.9.0-ed27034`).
2. Update `.env.preview-current.yaml`:
   ```bash
   sed -i "s|meditrust-local:v2.9.0-<bad>|meditrust-local:v2.9.0-<prev>|g" .env.preview-current.yaml
   sed -i "s|COMMIT_SHA:.*|COMMIT_SHA: '<prev>'|g" .env.preview-current.yaml
   ```
3. Recreate only `api` and `worker` (do not touch `postgres` or `mailpit`):
   ```bash
   sudo docker compose -p meditrust-preview \
     --env-file .env.ec2-preview \
     --env-file .env.keycloak-client \
     --env-file .env.preview-private/smtp.env \
     -f compose.yaml -f compose.local.yaml \
     -f .env.ec2-preview.yaml -f .env.preview-keycloak.yaml -f .env.preview-current.yaml \
     up -d --no-deps api worker
   ```
4. Verify live health matches `<prev>`:
   ```bash
   curl -sk --resolve 51.21.160.175:443:127.0.0.1 https://51.21.160.175/v1/health
   ```
5. Append the rollback entry to `/home/ubuntu/meditrust-preview/deployments.log`.

## 3. Isolated Database Restore Drill (Never Touches Live DB)
1. Take a fresh dump into `backups/`.
2. Create an isolated temp database (`meditrust_restore_drill_tmp`) with `OWNER medical_owner`.
3. Restore with `gunzip -c <backup> | psql -U medical_owner -d meditrust_restore_drill_tmp` and verify `ERRORS=0` and key table counts (`User`, `Document`, `Provider`, `DoctorProfile`, `Specialty`, `Appointment`).
4. Always drop `meditrust_restore_drill_tmp` in an `EXIT` trap.

### Verified Drill Record (2026-12-29T01:44:12Z)
- Backup: `backups/before-m13-drill-20261229T014412Z.sql.gz` (`166K`, SHA-256 `6d2aaa623e8922940531ecc0da06bac51e8ad68677017bcf99efb832bc96c37f`)
- Duration: `1s`, Errors: `0`
- Verified counts: `tables=32`, `users=87`, `documents=15`, `providers=12`, `doctors=60`, `specialties=24`, `appointments=84`
- Temp DB dropped immediately after verification; live `medical_portal` untouched.

## 4. Monitoring & Alerting Checklist
- **Liveness/Readiness:** External uptime monitor polling `GET https://51.21.160.175/v1/health` every 60s (alert on non-200 or missing `commitSha`).
- **Container health:** `meditrust-preview-api-1`, `meditrust-preview-postgres-1`, `meditrust-preview-mailpit-1` must report `(healthy)`.
- **Disk alert (action recommended):** Root disk is currently **90% used (`13G / 15G`, `1.6G free`)** due to accumulated local `meditrust-local:*` images. Keep the latest 3 images for rollback and prune older tags safely after owner confirmation.
- **Memory baseline:** `604Mi / 908Mi` used (`304Mi` available).
- **Caddy config reload note:** Caddy runs with `admin off`, so validate with `caddy validate` and restart `meditrust-public-web` rather than `caddy reload`.
- **Log alerts:** Watch `meditrust-preview-api-1` for 5xx spikes and `meditrust-preview-worker-1` for repeated `OCR extraction failed` or `queue` errors.
