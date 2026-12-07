# CVO — Production Deployment Guide

Production-ready deployment reference for the **Livestock & Poultry Dispersal Tracking System** (City Veterinary Office).

This document covers only **production**. For local development, see [`README.md`](README.md).

---

## 1. Architecture

Production runs a **single-origin** topology: one public URL, one host, no CORS.

```
                       ┌──────────────────────────────────────────────┐
 browser ──HTTP(S)──▶  │ frontend (nginx)                             │
                       │   • serves the React SPA (dist/)            │
                       │   • reverse-proxies:                        │
                       │       /api, /sanctum, /storage,            │
                       │       /secure-files, /up                    │
                       └───────────────────┬──────────────────────────┘
                                           │ internal network only
                       ┌───────────────────▼──────────────────────────┐
                       │ backend (nginx + php-fpm, supervisord)      │
                       │   • Laravel API, migrations on boot         │
                       └───────────────────┬──────────────────────────┘
                                           │ internal network only
                       ┌───────────────────▼──────────────────────────┐
                       │ db (mysql:8.4)                              │
                       │   • named volume db_data, no published port │
                       └──────────────────────────────────────────────┘
```

Key consequences of this design:

- The browser only ever sees **one origin**, so Sanctum's session cookies are first-party and **CORS never applies**.
- Only the **frontend port** is published (`WEB_PORT`, default `8080`). The API and MySQL are reachable only on the internal Compose network.
- `VITE_API_URL` must be **empty** for the single-origin proxy. Set an absolute URL only for a split-origin deploy (and rebuild — it is a build-time value).

### Images (multi-stage)

| Service  | Dockerfile             | Target       | Runtime                                |
|----------|------------------------|--------------|----------------------------------------|
| `db`     | `mysql:8.4`            | —            | utf8mb4 / `utf8mb4_unicode_ci`, volume `db_data`, `mysqladmin` healthcheck |
| `backend`| `backend/Dockerfile`   | `production` | nginx + php-fpm under supervisord, PHP 8.4, non-root `app` user |
| `frontend`| `frontend/Dockerfile`  | `production` | `nginx:1.27-alpine` serving `dist/` + the reverse proxy |

Build context for **both** images is the **repository root** (not the subproject directory):

```bash
docker build -f backend/Dockerfile  .
docker build -f frontend/Dockerfile .
```

`mobile/` is intentionally **not** containerized.

### What the backend entrypoint does on every start

`backend/docker/entrypoint.sh` is idempotent and runs in this order:

1. Creates `backend/.env` from `.env.docker.example` — **development only**; production gets real environment variables and no `.env`.
2. Refuses to boot if `APP_KEY` is empty (production); generates one in development.
3. Waits for MySQL over a TCP probe (`DB_HOST:DB_PORT`).
4. `php artisan storage:link`
5. `php artisan migrate --force` — migrations always run automatically.
6. `php artisan db:seed --force` **only** when `RUN_SEEDERS=true` (off by default).
7. With `APP_ENV=production`: caches config, routes and views (development clears them instead).
8. Rebinds nginx to `$PORT` when a platform injects one (Render sets `10000`); otherwise it stays on `8080`.
9. Starts supervisord (nginx + php-fpm).

---

## 2. Prerequisites

- Docker Engine/Desktop with Compose **v2** (`docker compose version` ≥ 2.x).
- ~4 GB free RAM for build and run.
- **No** local PHP, Node.js or MySQL needed.
- Outbound HTTPS for pulling base images and (on first build) package registries.
- For a real deployment: a TLS terminator in front of the frontend port (Caddy, nginx, a cloud load balancer, or your PaaS's edge).

Default ports — `WEB_PORT` is the only one the production file reads:

| Variable      | Default | Where it applies                                         |
|---------------|---------|----------------------------------------------------------|
| `WEB_PORT`    | `8080`  | `.env.production` — the single public entry point         |
| `API_PORT`    | `8005`  | `docker-compose.yml` only (`make up`); ignored in prod    |
| `DB_HOST_PORT`| `3307`  | `docker-compose.yml` only (`make up`); ignored in prod    |

---

## 3. Configuration (`.env.production`)

```bash
cp .env.production.example .env.production
```

`.env.production` is **gitignored** — only the `*.example` files are committed. Never commit secrets.

### Required variables

Staff email verification and password resets additionally require the Gmail SMTP block in the template below; without it Laravel still boots but cannot deliver verification links or reset codes.

The compose file refuses to start (`${VAR:?...}`) without these:

| Variable | Example | Notes |
|----------|---------|-------|
| `DB_DATABASE` | `cvo` | MySQL database name (created by the `db` service) |
| `DB_USERNAME` | `cvo_user` | MySQL application user |
| `DB_PASSWORD` | *(strong, random)* | Application password |
| `DB_ROOT_PASSWORD` | *(strong, random)* | MySQL root password (healthcheck + admin) |
| `APP_KEY` | `base64:...` | See [§4](#4-generate-app_key) — the entrypoint exits if empty |
| `APP_URL` | `https://cvo.example.gov.ph` | The **public** origin users visit (single-origin ⇒ the frontend origin) |
| `FRONTEND_URL` | *(empty)* | Origin emailed links point at. Empty ⇒ `APP_URL`; never `localhost`, or verification links only open on the server |
| `SANCTUM_STATEFUL_DOMAINS` | `cvo.example.gov.ph` | Host + port, **no scheme** — the public host of the app |

### Optional variables

| Variable | Default | When to change it |
|----------|---------|-------------------|
| `WEB_PORT` | `8080` | Host port for the public entry point |
| `SESSION_DOMAIN` | *(empty, host-only cookie)* | Set to the public domain only if TLS is terminated behind a proxy that rewrites `Host` |
| `SESSION_SECURE_COOKIE` | `false` | Set `true` once you serve over **HTTPS** |
| `CORS_ALLOWED_ORIGINS` | *(empty)* | Only if something genuinely calls the API cross-origin |
| `RUN_SEEDERS` | `false` | `true` for a one-off seeding run, then set back |
| `SEED_ACCOUNT_PASSWORD` | *(empty)* | Fixed password for the two seeded accounts. Empty generates and prints one random password in production; local/testing fall back to `password` |
| `MAIL_*` | Gmail SMTP | Required for staff verification and password-reset email; see the template below |
| `SECURITY_EMAIL_VERIFICATION_EXPIRY_HOURS` | `24` | How long an emailed staff-verification link stays valid |
| `VITE_API_URL` | *(empty)* | **Build-time.** Leave empty for single-origin; absolute API URL only for a split-origin deploy |

### `.env.production` template

```dotenv
# --- Compose / database (required) ---
DB_DATABASE=cvo
DB_USERNAME=cvo_user
DB_PASSWORD=change-me
DB_ROOT_PASSWORD=change-me-too

# --- Laravel (required) ---
APP_KEY=base64:PASTE_GENERATED_KEY
APP_URL=https://cvo.example.gov.ph

# Host:port of the public origin, no scheme (required)
SANCTUM_STATEFUL_DOMAINS=cvo.example.gov.ph

# --- Cookies / CORS ---
SESSION_DOMAIN=
SESSION_SECURE_COOKIE=false   # set true once served over HTTPS
CORS_ALLOWED_ORIGINS=

# --- Mail: Gmail SMTP for password-reset codes ---
# MAIL_PASSWORD is a 16-character Google App password, not the Gmail login
# password. Keep it in this untracked file or a secret manager.
MAIL_MAILER=smtp
MAIL_SCHEME=null
MAIL_HOST=smtp.gmail.com
MAIL_PORT=587
MAIL_USERNAME=samplekylleuser@gmail.com
MAIL_PASSWORD=
MAIL_FROM_ADDRESS=samplekylleuser@gmail.com
MAIL_FROM_NAME="CVO"

# --- Seeding (keep false in production) ---
RUN_SEEDERS=false
# Optional; empty generates a one-time password in the seed output.
SEED_ACCOUNT_PASSWORD=

# --- Public port / build args ---
WEB_PORT=8080
VITE_API_URL=
```

---

## 4. Generate `APP_KEY`

Production **never** generates a key automatically. Any one of these works:

```bash
# 1. No PHP, no Docker image needed (openssl ships with Git Bash, macOS, Linux).
#    Equivalent to `php artisan key:generate --show`: base64 of 32 random bytes.
printf 'base64:%s\n' "$(openssl rand -base64 32)"

# 2. With local PHP
php artisan key:generate --show

# 3. Makefile (dev stack must be running)
make key
```

Paste the whole `base64:...` value into `APP_KEY` in `.env.production`.

### Password reset (email OTP) flow

The reset feature is three public API calls, all rate-limited and all
enumeration-safe:

| Endpoint | Purpose |
|----------|---------|
| `POST /api/v1/forgot-password` | Issues a random 6-digit code by Gmail SMTP. Always answers 200 with the same body, whether or not the address exists. A second request within 60 seconds sends nothing. |
| `POST /api/v1/verify-reset-code` | Verifies the code (max 5 wrong guesses), deletes it on success, and returns a short-lived single-use `reset_token`. The code is never returned. |
| `POST /api/v1/reset-password` | Accepts `email`, `reset_token`, `password`, `password_confirmation`. Also still accepts the administrator invite `token` path. |

Codes are stored only as a bcrypt hash, expire after 10 minutes, and are
deleted on use, on expiry, or after five failures. The reset ticket lives in
the cache for 15 minutes and is consumed on the password change; a password
change revokes every session and API token for the account and clears its
lockout. The user must then sign in with the new password — the reset never
logs them in automatically.

### Staff email verification flow

A newly created staff account is **pending verification**: `users.email_verified_at`
stays `null`, and sign-in is refused until the owner opens the emailed link.
This applies whether the administrator typed a password or left the account
passwordless. Existing accounts are backfilled as verified by the
`2026_11_25_100000_create_email_verification_tokens_table` migration, so a
deploy does not lock out current staff.

| Endpoint | Purpose |
|----------|---------|
| `POST /api/v1/admin/users` | Creates the account and sends the branded verification email through Gmail SMTP. Response includes `verification.email_sent` and `verification.expires_in_hours`; the account exists even if the transport fails, so the admin can resend. |
| `POST /api/v1/email/verify` | Public. Validates the emailed token server-side, stamps `email_verified_at`, deletes the token, and (for an account with no password) returns a one-time `setup_url`. |
| `POST /api/v1/admin/users/{id}/verification-email` | Admin-only resend. Rotates the token, so the previous link stops working immediately. |
| `POST /api/v1/forgot-password` | For a verified account, issues the usual 6-digit OTP. For an unverified account it sends a fresh verification email instead, and the response stays generic. |

Tokens are 64 random characters, stored only as a SHA-256 hash, one live row
per account. The emailed URL points at the SPA's `/verify-email?token=...`
page, so it works from any device or browser; the page only posts the token —
the backend decides the outcome. Links expire after
`SECURITY_EMAIL_VERIFICATION_EXPIRY_HOURS` (default 24) and are single-use.

In **User Management** the statuses are `Pending verification`,
`Active / Verified`, `Verification expired`, and `Disabled`. Resending is
available on pending/expired rows and in the account activity drawer.
Disabling (`DELETE /api/v1/admin/users/{id}`) never verifies the address;
reactivating an unverified account leaves it pending.

Deploying a changed mail configuration requires recreating the backend
container (environment variables are read at boot) and, in production, the
entrypoint rebuilds the cached config:

```bash
make prod-up       # rebuild + recreate
make prod-ps       # confirm healthy
docker compose --env-file .env.production -f docker-compose.prod.yml logs backend
```

> Compose interpolates `${APP_KEY:?...}` for **every** command, so `backend` cannot start while `APP_KEY` is empty — including a `docker compose run` meant to generate it. If you want to use the image itself (`make prod-key`), put a throwaway value in `.env.production` first (`APP_KEY=base64:placeholder`), run the command, then replace it with the printed key.

Rotating the key invalidates all existing sessions and encrypted attributes — treat it as a secret and store it in your secret manager.

---

## 5. Deploy — Docker Compose (self-hosted / VM)

### First deploy

```bash
cp .env.production.example .env.production
$EDITOR .env.production          # DB_*, APP_KEY, APP_URL, SANCTUM_STATEFUL_DOMAINS

make prod-up                     # = docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
```

Or, without `make`:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
```

The app is then available at **http://\<host\>:8080** (or `WEB_PORT`).

### Day-2 commands

```bash
make prod-up      # build + start
make prod-ps      # container status + health
make prod-logs    # tail logs (all services)
make prod-down    # stop (data volume is kept)
```

Migrations run automatically on every boot. To run them by hand:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml exec backend \
  php artisan migrate --force
```

Raw equivalents work too, e.g.:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml logs -f backend
docker compose --env-file .env.production -f docker-compose.prod.yml exec backend php artisan tinker
```

### One-off seeding

The two staff accounts are **never** created unless you ask:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml \
  exec backend php artisan db:seed --force
```

Then keep `RUN_SEEDERS=false`. The seeders use `updateOrCreate`, so repeating a seed is safe and updates the existing `admin` / `technician` rows in place (their IDs and related records are preserved).

Seed passwords come from `SEED_ACCOUNT_PASSWORD`. When it is empty, production generates a random password and prints it once in the seed output; replace it with **Forgot password?** (which needs the Gmail SMTP block below). Existing databases can be switched to the two Gmail addresses without a fresh migration:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml \
  exec backend php artisan db:seed --class=DatabaseSeeder --force
```

### Putting TLS in front

Terminate TLS at the edge (Caddy, nginx, a cloud LB) and proxy to `WEB_PORT`:

```nginx
# Plain HTTP is redirected, never served.
server {
    listen 80;
    server_name cvo.example.gov.ph;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name cvo.example.gov.ph;
    # ssl_certificate ...; ssl_certificate_key ...;

    client_max_body_size 12m;   # matches the frontend nginx / PHP upload ceiling

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        # REQUIRED: the SPA's nginx emits HSTS only when this says https.
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

**HSTS and redirect responsibility.** TLS is terminated at this edge (or by
Render's edge), not inside the application containers. The frontend nginx in
this repo adds `Strict-Transport-Security` only when the request's
`X-Forwarded-Proto` is `https`; the Laravel API applies the same rule. Keep the
redirect above (or the platform's equivalent) so a visitor who types `http://`
never reaches the app over plain HTTP. Render terminates TLS automatically and
forwards the original scheme, so no extra HSTS configuration is needed there.

With HTTPS live, set in `.env.production` and restart:

```dotenv
SESSION_SECURE_COOKIE=true
```

and make `APP_URL` / `SANCTUM_STATEFUL_DOMAINS` match the public origin exactly (`https://host` / `host`).

---

## 6. Deploy — Render (blueprint)

[`render.yaml`](render.yaml) defines two Docker web services from this repo:

| Service | Dockerfile | Health check | Purpose |
|---------|-----------|--------------|---------|
| `cvo-backend`  | `backend/Dockerfile`  | `/up`  | Laravel API |
| `cvo-frontend` | `frontend/Dockerfile` | `/`    | SPA + reverse proxy (the URL users open) |

Both build with the **repo root** as context (`dockerfilePath: backend/Dockerfile` / `frontend/Dockerfile`) — the same command as the local compose build.

### Database

Render has **no managed MySQL**, and the backend image ships `pdo_mysql` but not `pdo_pgsql`, so point the backend at an **external MySQL** (Aiven, Clever Cloud, Railway, TiDB Cloud, …) via `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD` in the Render dashboard. Alternatively run MySQL as its own service with a persistent disk (paid).

### Required dashboard values (`sync: false`)

Set these in the Render dashboard — the blueprint deliberately leaves every hostname-dependent value unset (`sync: false`), so nothing is hard-coded to someone else's service URLs:

| Service | Key | Value |
|---------|-----|-------|
| `cvo-backend` | `APP_KEY` | output of §4 |
| `cvo-backend` | `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD` | your external MySQL |
| `cvo-backend` | `APP_URL` | the **frontend** origin, e.g. `https://cvo-frontend.onrender.com` |
| `cvo-backend` | `SANCTUM_STATEFUL_DOMAINS` | the frontend **host**, no scheme: `cvo-frontend.onrender.com` |
| `cvo-backend` | `FRONTEND_URL` | the frontend origin (password-reset / account-setup links) |
| `cvo-backend` | `MAIL_MAILER`, `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_FROM_ADDRESS` | SMTP values: `smtp`, `smtp.gmail.com`, `587`, the office mailbox address, and the same address as the sender |
| `cvo-backend` | `MAIL_PASSWORD` | the 16-character Google App password (secret) |
| `cvo-backend` | `SEED_ACCOUNT_PASSWORD` | optional fixed password for the two seeded staff accounts |
| `cvo-frontend` | `BACKEND_UPSTREAM` | the backend's public origin, e.g. `https://cvo-backend.onrender.com` |

Use the hostnames Render actually assigned your two services (the dashboard shows them) — the `cvo-frontend`/`cvo-backend` names above are only the blueprint's defaults. `APP_URL`, `SANCTUM_STATEFUL_DOMAINS` and `FRONTEND_URL` must all name the **frontend**; only `BACKEND_UPSTREAM` names the backend, because the proxy is what calls it.

Everything else is already set in the blueprint: `APP_ENV=production`, `APP_DEBUG=false`, `SESSION_DRIVER=database`, `SESSION_SECURE_COOKIE=true`, `SESSION_SAME_SITE=lax`, `CACHE_STORE=file`, `RUN_SEEDERS=false`, `VITE_API_URL=""`, `CORS_ALLOWED_ORIGINS=""`.

### Deploy

1. Push to the repo (both services use `autoDeployTrigger: commit`), or click **Manual Deploy**.
2. Open the **frontend** URL — that is the app. The backend's own URL answers Laravel's welcome page on `/`; it is the API, not the UI.
3. First run: set `RUN_SEEDERS=true` on `cvo-backend`, redeploy (or trigger a restart) to create the two staff logins, then set it back to `false`. Keep `MAIL_PASSWORD` set or password-reset emails cannot be delivered.

### Render notes

- **Password-reset email does not work on the free plan.** Free Render web services cannot open outbound connections on ports `25`, `465` or `587`, so Gmail SMTP times out no matter how correct `MAIL_PASSWORD` is. Either move `cvo-backend` to any paid instance type, or send over an HTTPS mail API instead of SMTP (Postmark/Resend — Laravel has a transport for both; add `symfony/postmark-mailer` or `resend/resend-php` and set `MAIL_MAILER` plus that provider's key). The blueprint declares the `MAIL_*` keys, so a missing variable can no longer silently fall back to the `log` mailer.
- The frontend nginx proxy reaches the backend over its **public** URL because free Render services cannot use private networking, so `proxy_ssl_server_name on` is already configured and `Host $proxy_host` avoids an edge routing loop.
- `VITE_API_URL` is a **build-time** value on Render (passed as a Docker build arg). Changing it requires a rebuild, not a restart.
- `CACHE_STORE=file` keeps cache hits off the network (the MySQL instance is external to Render); the cache is rebuilt after each deploy on this single-instance service.
- The entrypoint rebinds nginx to `$PORT` (Render defaults to `10000`), so port detection never fails the deploy.

---

## 7. Mobile app in production

`mobile/` is not containerized. Set `EXPO_PUBLIC_API_URL` to an address the device can reach:

- Public single-origin deploy: the **backend's public origin** (the API), e.g. `https://cvo-api.example.gov.ph`.
- LAN testing: `http://<host-LAN-IP>:8005` with the dev stack running (`0.0.0.0` binding is already in place). Physical devices cannot use `localhost`.
- Android emulator: `http://10.0.2.2:8005` · iOS simulator: `http://localhost:8005`.

The API must be reachable from the device; in production that means publishing the backend port or fronting it with TLS — the compose prod file publishes **only** the frontend port by design.

---

## 8. Verification checklist

Run after every deploy:

```bash
# 1. Containers healthy
docker compose --env-file .env.production -f docker-compose.prod.yml ps

# 2. Health endpoint through the public origin (proxied /up)
curl -fsS http://localhost:8080/up

# 3. API reachable through the proxy (session-free endpoint)
curl -fsS -o /dev/null -w '%{http_code}\n' http://localhost:8080/api/v1/site
# 200 — any other status means the /api proxy or the backend is down

# 4. SPA served
curl -fsS -o /dev/null -w '%{http_code}\n' http://localhost:8080/
# 200 with text/html; /assets/* are immutable-cached, /index.html is no-store

# 5. Only the frontend is published (backend/db must show no host ports)
docker ps --filter 'name=cvo-prod' --format '{{.Names}}\t{{.Ports}}'
# expect 0.0.0.0:8080->80/tcp on the frontend container, nothing on the others
```

In the browser:

- Login page loads over **HTTPS**, no mixed-content warnings.
- Login succeeds; the session cookie is `Secure`, `HttpOnly`, `SameSite=Lax` and scoped to the public host.
- Images/avatars render (they come from `/storage/` and `/secure-files/`, both proxied).
- A role-restricted page is blocked for the wrong role (permissions are enforced in the API, not just the UI).

On Render: both services show **Healthy** (`/up` and `/`), and the frontend URL loads the app.

---

## 9. Backups, recovery & integrity

CVO ships its own encrypted backup system. The full operator runbook is
[docs/RECOVERY.md](docs/RECOVERY.md); this section is the production summary.

### Data volumes

| Volume | Mount | Contents |
| --- | --- | --- |
| `db_data` | `/var/lib/mysql` | MySQL data |
| `app_storage` | `storage/app` | uploads, signed photos, public documents |
| `app_logs` | `storage/logs` | Laravel logs |
| `backup_storage` | `storage/app/backups` | encrypted local backup sets and `.cvobak` packages |

`backup_storage` is separate from `app_storage` so a bad file restore cannot
destroy the backups. All four survive `docker compose up --build`.

> **Existing deployment:** older stacks had no `app_storage` volume. Before the
> first rebuild, copy the running container's uploads to the host, start the
> new stack, then copy them into the volume. The exact commands are in
> [docs/RECOVERY.md §2](docs/RECOVERY.md#2-where-backups-live). Do this before
> `up -d --build`, not after.

Never run `docker compose down -v`: it deletes every volume above.

### Required configuration

```dotenv
# A long office passphrase. Without it backups are disabled, never written
# unencrypted. There is no recovery key: losing it loses every backup.
BACKUP_PASSPHRASE=

# local is always written; add a Laravel filesystem disk for an off-server copy.
BACKUP_DISKS=local
BACKUP_SCHEDULE_ENABLED=true

# Needed only for the weekly throwaway-schema restore test. The live DB user
# should NOT have CREATE DATABASE rights.
BACKUP_SCRATCH_DB_USERNAME=
BACKUP_SCRATCH_DB_PASSWORD=
```

Store the passphrase in a password manager and on paper in two separate
physical locations. Do not put it in the repository, chat, tickets or the USB
label. Changing it later only affects new backups; old packages still need the
old passphrase.

### Schedule

Production supervisord runs the scheduler and queue worker, so these execute
without a host cron entry. Defaults are Asia/Manila and can be changed in
**Admin → Backup & Recovery → Settings** (restart the backend to pick up
`.env` cron changes):

| Job | Default |
| --- | --- |
| Full backup (database + files) | daily 02:00 |
| Database-only | every 6 hours |
| Scratch restore test | Monday 03:00 |
| Integrity check | daily 02:15 |
| Archive purge | daily 02:30, after the full backup |

A pre-migration backup also runs in `backend/docker/entrypoint.sh` whenever
`migrate:status` reports pending migrations. An empty passphrase skips it with
a warning rather than creating a readable dump. Failed backups, verification
(including the weekly scratch restore test) and restores email the
administrators.

### Operate

```bash
COMPOSE="docker compose --env-file .env.production -f docker-compose.prod.yml"

# Full backup now, verify locally and upload to configured remote disks.
$COMPOSE exec -T backend php artisan backup:run --type=full

# Verify the newest set and restore it into a throwaway schema.
$COMPOSE exec -T backend php artisan backup:verify --restore-test

# Copy the newest verified package to a mounted USB/offline directory.
$COMPOSE exec -T backend php artisan backup:export-usb /media/usb/cvo

# Daily tamper/evidence check.
$COMPOSE exec -T backend php artisan integrity:check

# Dry-run a restore, then queue the real one from the admin page or CLI.
$COMPOSE exec -T backend php artisan backup:restore <set-id> --database --files --dry-run
$COMPOSE exec -T backend php artisan backup:restore <set-id> --database --files
```

The admin page `/dashboard/admin/backups` shows status, disk space, the latest
verified set, download/upload, retention, restore confirmation (password plus
typed `RESTORE`), and **System health** findings. Permissions are
`backups.view`, `backups.create`, `backups.download`, `backups.restore` and
`backups.manage_settings`.

### Offline package

Downloading creates `<set-id>.cvobak`, a ZIP of already encrypted parts plus
`header.json` and `manifest.json`. The SHA-256 is shown in the UI and returned
as `X-Backup-SHA256`; write it with the USB label. The passphrase is still
required to decrypt it.

A bare-metal recovery can import the package directly:

```bash
$COMPOSE cp ./cvo-backup-....cvobak backend:/tmp/
$COMPOSE exec -T backend php artisan backup:restore /tmp/cvo-backup-....cvobak --database --files
```

Use the same `APP_KEY` as the original deployment. The command verifies every
checksum, imports the set, takes a safety backup, enables maintenance mode,
restores, migrates, clears caches and audits the result.

### Retention and limits

Default retention is 7 daily, 4 weekly and 12 monthly, with a hard floor of 3
sets; a set marked **Keep** is never pruned. Pruning deletes local parts and
remote uploads with an audit entry. Verified sets are also kept for
`BACKUP_KEEP_VERIFIED_DAYS` (default 365).

The local volume is still one failure domain until a remote disk or USB copy
exists. Remote uploads are whole-package, not resumable; browser uploads are
chunked. The scratch restore test needs `BACKUP_SCRATCH_DB_*` or equivalent
MySQL grants. Integrity findings are evidence, not prevention, and CVO does
not auto-fix tampered rows or files. See the limits in
[docs/RECOVERY.md §10](docs/RECOVERY.md#10-limits).

For an external/Render database, keep the provider's snapshots as well; the
CVO backup is the application-consistent copy, not a replacement for the
provider's disaster recovery.

---

## 10. Upgrades & rollback

```bash
# Upgrade
git pull
make prod-up        # rebuilds images, restarts; migrations run on boot

# Roll back to a previous image/tag
git checkout <previous-sha>
make prod-up
# then apply any *backward-compatible* migration state if the rollback
# expects an older schema — restore the matching DB dump when in doubt.
```

Deploy ordering that keeps downtime low: build first, then restart.

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml build
docker compose --env-file .env.production -f docker-compose.prod.yml up -d
```

Because migrations run in the entrypoint with `--force`, a bad migration fails fast in the logs (`docker compose ... logs backend`) rather than at first request.

---

## 11. Troubleshooting

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| Container exits with `APP_KEY is empty in production` | `APP_KEY` not set | Generate it (§4) and restart |
| Compose refuses to start: `set DB_DATABASE in .env.production` | Missing required var | Fill in `.env.production` (§3) |
| `419` / CSRF on login | Origin or session misconfigured | `APP_URL`, `SANCTUM_STATEFUL_DOMAINS` and the URL in the browser must match (host:port, no scheme for Sanctum) |
| Cookie not sent after enabling HTTPS | `SESSION_SECURE_COOKIE` still `false` | Set it `true`, restart |
| Blank page / old bundle after a deploy | Stale `index.html` or assets | Rebuild: `docker compose ... up -d --build`; `index.html` is `no-store`, assets are hashed |
| API calls fail, images broken on Render | `BACKEND_UPSTREAM` unset or wrong | Set it to the backend's public origin on the frontend service |
| nginx dies with `host not found in upstream "backend"` | Compose service name used outside the compose network | Use `BACKEND_UPSTREAM` (the template is an envsubst variable; the image defaults to `http://localhost:8080`) |
| Frontend builds but the API URL is wrong | `VITE_API_URL` changed without a rebuild | It is a **build-time** arg — rebuild the frontend image |
| Port already in use | Host port conflict | Change `WEB_PORT` in `.env.production` and restart |
| Migrations not applied | Entrypoint failed before step 4 | `docker compose ... logs backend` — the entrypoint exits non-zero (`set -eu`) |
| Backend healthcheck failing | PHP-FPM/nginx not up | `docker compose ... logs backend`, check supervisord output |
| Verification link never arrives / "Account created — email not sent" | Gmail App password missing/invalid, or mail blocked | Set `MAIL_PASSWORD` to the 16-character App password, then use **Resend verification** on the account row. Check `docker compose ... logs backend` for the transport message and the spam folder. |
| Sign-in says "Verify your email address before signing in" | The account is pending verification (or the link expired) | Open the emailed link, or use **Resend verification** in User Management. Do not flip `email_verified_at` by hand. |
| Reset email never arrives | Gmail App password missing/invalid, or mail blocked | Set `MAIL_PASSWORD` to the 16-character App password, check `docker compose ... logs backend` (the failure now logs the transport message), and look in the Gmail spam folder |
| Reset request answers "a code has been sent" but the service log says `mail could not be sent` | Mailer is misconfigured or the host drops SMTP egress | Read the logged transport message: `535` = bad App password; a timeout on ports `25`/`465`/`587` = the host blocks SMTP (all free Render web services do) — use a paid instance or an HTTPS mail API |
| Seeded staff accounts exist unexpectedly | `RUN_SEEDERS=true` left on | Set it back to `false`; disable/delete the unneeded users |

---

## 12. Security checklist

- [ ] `.env.production` is **not** committed (gitignored; only `*.example` in git).
- [ ] `APP_KEY`, `DB_PASSWORD`, `DB_ROOT_PASSWORD` are strong and stored in a secret manager.
- [ ] `APP_DEBUG=false` and `APP_ENV=production` (set by the compose file / blueprint).
- [ ] `RUN_SEEDERS=false` outside the one-off seeding run; unneeded seeded accounts removed.
- [ ] `MAIL_PASSWORD` is a Gmail **App password** stored only in the untracked environment/secret manager — never committed, logged or placed in `.env.example`.
- [ ] TLS enabled end-to-end; `SESSION_SECURE_COOKIE=true`.
- [ ] Only the frontend port published; DB and API stay on the internal network.
- [ ] MySQL root password never used by the application (the app uses `DB_USERNAME`).
- [ ] Database backups scheduled and restore-tested.
- [ ] Base images and dependencies refreshed periodically (`docker compose ... build --no-cache`).

---

## Quick reference

```bash
# First deploy
cp .env.production.example .env.production   # then edit
printf 'base64:%s\n' "$(openssl rand -base64 32)"   # paste into APP_KEY
make prod-up

# Everyday
make prod-ps      make prod-logs      make prod-down

# Health + API smoke check
curl -fsS http://localhost:8080/up
curl -fsS http://localhost:8080/api/v1/site
```

See [`README.md`](README.md) for development setup, `make help` for every target, and [`render.yaml`](render.yaml) for the PaaS blueprint.
