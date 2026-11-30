# CVO backup, restore and tamper recovery

This runbook covers the encrypted backup system, offline `.cvobak` copies,
guarded restores, and evidence integrity checks. It is written for the person
who has to recover CVO at 2 a.m., not only for developers.

> **The passphrase is the backup.** Backups are AES-256-GCM encrypted with
> `BACKUP_PASSPHRASE`. There is no recovery key, no vendor escrow and no way to
> decrypt a package without it. Store at least two printed copies in separate
> physical locations and one copy in the office password manager. Losing the
> passphrase loses every backup, including the USB copies.

## 1. What is protected

| Layer | Protection |
| --- | --- |
| Database | Consistent MySQL dump (`--single-transaction --routines`) encrypted into `database.sql.enc` |
| Uploaded files | `storage/app/private` and `storage/app/public` encrypted into `files.zip.enc` |
| Manifest | SHA-256 checksums for every part, row counts, file counts, app version, migration batch, audit-chain head |
| Offline copy | `.cvobak` ZIP containing **already encrypted** parts plus `header.json` and `manifest.json` |
| Audit log | SHA-256 hash chain over `activity_logs` |
| File evidence | Ledger of SHA-256 hashes for uploaded files |
| Application code | SHA-256 baseline for PHP/JS source files |

The archive under `storage/app/backups` and transient framework caches are
excluded from file backups. Passwords, session data and the passphrase itself
are never included deliberately; a database dump still contains password
hashes and must be protected like the live database.

## 2. Where backups live

- Local: `storage/app/backups/` (inside `backup_storage` in production).
- Optional remote: every configured Laravel filesystem disk in `BACKUP_DISKS`.
  Upload happens only after local checksums and the manifest verify.
- Offline: download a `.cvobak` from the admin page or run
  `php artisan backup:export-usb /media/usb/cvo`.

The production Compose stack uses three named volumes:

| Volume | Mount | Why |
| --- | --- | --- |
| `backup_storage` | `storage/app/backups` | survives every image rebuild; can be backed up separately |
| `app_storage` | `storage/app` | photos, signatures, avatars and public documents |
| `app_logs` | `storage/logs` | Laravel logs survive rebuilds |

`backup_storage` is deliberately separate from `app_storage`, so deleting or
restoring uploads cannot destroy the backup history. The database remains in
`db_data`.

### Existing deployment: add the volumes without losing uploads

Older production stacks baked `storage/app` into the container. Before the
first `up --build` with the named volumes, copy the old container's files out:

```bash
# 1. Copy the CURRENT container's uploads to the host.
docker compose --env-file .env.production -f docker-compose.prod.yml \
  cp backend:/var/www/html/storage/app ./app-storage-migration

# 2. Build and start with the new volumes.
docker compose --env-file .env.production -f docker-compose.prod.yml \
  up -d --build

# 3. Copy the files into the new app_storage volume.
docker compose --env-file .env.production -f docker-compose.prod.yml \
  cp ./app-storage-migration/. backend:/var/www/html/storage/app/

# 4. Check a known photo, then keep ./app-storage-migration until a backup
#    and a restore test have both succeeded.
```

Do not run `docker compose down -v`; it deletes `db_data`, `app_storage` and
`backup_storage` permanently.

## 3. Schedule

With `BACKUP_SCHEDULE_ENABLED=true` (the default), the production supervisord
runs `schedule:run` and the queue worker. In Asia/Manila:

| Job | Default | Notes |
| --- | --- | --- |
| Full backup (DB + files) | daily 02:00 | `withoutOverlapping`, `onOneServer`, background |
| Database-only | every 6 hours | cheap recovery point |
| Scratch restore test | Monday 03:00 | restores into a throwaway schema and compares row counts |
| Integrity check | daily 02:15 | hash chain, file ledger, row anomalies, code hashes |
| Archive purge | daily 02:30 | runs after the nightly full backup |

Admins can change the two backup cron expressions and retention in
**Admin → Backup & Recovery → Settings**. The schedule is only read when the
scheduler boots; restart the backend (or wait for the next deploy) after
changing cron strings in `.env`.

Every deploy that may run migrations also creates a pre-migration backup in
`backend/docker/entrypoint.sh` when `migrate:status` reports pending
migrations. An empty passphrase disables creation rather than writing an
unencrypted archive.

A failed backup, verification (including the weekly scratch restore test), or
restore emails the administrators. Mail outages never hide the failure: the
set row, audit entry and logs still record it.

## 4. Commands

All commands run inside the backend container in production:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml \
  exec -T backend php artisan backup:run --type=full
```

```bash
php artisan backup:run --type=full|database|files [--no-upload]
php artisan backup:verify [set-id] [--restore-test]
php artisan backup:restore <set-id|database-id|/path/file.cvobak> \
  [--database] [--files] [--dry-run]
php artisan backup:export-usb /media/usb/cvo
php artisan integrity:check [--baseline]
```

- `--type=database` is the smallest recovery point; `--type=files` protects
  uploads only; a **full** backup is what a bare-metal restore needs.
- `--no-upload` keeps the verified local copy and skips remote disks.
- `backup:verify --restore-test` needs a MySQL account allowed to create and
  drop a throwaway schema. Configure `BACKUP_SCRATCH_DB_USERNAME` /
  `BACKUP_SCRATCH_DB_PASSWORD` with a privileged account; the live application
  user should not have `CREATE DATABASE`.
- `backup:restore` with a `.cvobak` path first imports the offline package,
  then performs the same guarded restore. This is the bare-metal path.

## 5. Retention

Default: 7 daily, 4 weekly and 12 monthly, with a hard floor of **3** sets.
A set marked **Keep** is never pruned. Pruning is audited and removes local
parts plus uploaded remote objects. The newest verified set is always retained.
A verified set is also kept for `BACKUP_KEEP_VERIFIED_DAYS` (365 by default) so
the weekly restore test has a known-good target.

Change retention in the admin UI; environment values are only the defaults.
Never reduce retention below the floor while investigating an incident.

## 6. Download, USB and offline restore

**Download** on the admin page streams the `.cvobak` package. The response
carries `X-Backup-SHA256`; the UI shows the checksum so it can be written on
the USB label or in the offline log. A package is a normal ZIP:

```
header.json          format, set id, created/verified timestamps, SHA-256
manifest.json        parts, checksums, row counts, file counts, audit head
database.sql.enc     AES-256-GCM encrypted database dump
files.zip.enc        AES-256-GCM encrypted upload archive
```

The parts remain encrypted inside the ZIP. Copying the USB does not expose
data without the passphrase.

**Upload** on the same page accepts a `.cvobak`, checks the ZIP magic before
reading it, stages chunks (8 MiB by default), previews the manifest, verifies
every part checksum, and refuses a set id that is already imported. A failed
upload is removed; it never silently overwrites a set.

**Bare-metal restore (new server, empty database):**

1. Install the same or newer CVO release with an empty database and the
   production `.env`. Restore the **same `APP_KEY`** from the password manager;
   encrypted columns and existing sessions depend on it.
2. Set `BACKUP_PASSPHRASE` to the office passphrase.
3. Start the backend and copy the `.cvobak` into the container:
   `docker compose ... cp ./cvo-backup-....cvobak backend:/tmp/`.
4. Stop the queue worker and scheduler, then run:
   `php artisan backup:restore /tmp/cvo-backup-....cvobak --database --files`
5. The command imports and verifies the package, takes a safety backup, puts
   the app in maintenance mode, restores the database and files, runs
   migrations, clears caches and brings the app back up. Read the JSON output;
   a failure leaves maintenance mode on and preserves the safety backup.
6. Sign in, check a beneficiary, a photo and the dashboard counts, then run
   `php artisan integrity:check`. Expect the historical findings you already
   know about; new critical findings mean investigate before announcing
   recovery.

If the restore target is not Docker, the same commands run with the project's
PHP binary; `mysqldump`/`mysql` (or `mariadb-dump`/`mariadb`) must be on PATH or
set via `BACKUP_DUMP_BINARY` / `BACKUP_MYSQL_BINARY`. MySQL 8's
`caching_sha2_password` is handled by a PDO fallback when the Alpine MariaDB
client cannot authenticate; the PDO path needs the PHP `pdo_mysql` extension.

## 7. Restore guardrails

A restore from the admin UI requires:

- `backups.restore` permission;
- the administrator's **current password**;
- typing **RESTORE**;
- choosing database, files or both.

The restore runs on the queue, not in the HTTP request. It always:

1. verifies checksums and manifest before touching live data;
2. creates a fresh **safety backup** (a failed restore is itself recoverable);
3. enables maintenance mode;
4. restores the selected parts;
5. runs `migrate --force`, clears config/route/view/cache;
6. writes an audit entry and disables maintenance mode.

`--dry-run` (or the UI dry-run) verifies and lists what would change without
writing live data. Prefer a dry run first on an unfamiliar package.

## 8. What integrity checking detects

`php artisan integrity:check` (and the nightly job) reports findings; it never
auto-fixes anything.

- **Audit chain:** recomputes every row hash, checks each `prev_hash`, and
  detects edits, deletions and gaps. A gap that existed before the first
  baseline is recorded once as a warning. A later gap is **critical**.
- **File ledger:** missing, modified and unknown uploads. The first run
  baselines existing uploads; uploads written through the app are recorded at
  creation and deletion. Unknown files are reported, not deleted.
- **Row anomalies:** large unexplained drops in core table counts.
- **Application code:** changed PHP/JS files compared with the deployed
  baseline.

Findings appear in **Admin → Backup & Recovery → System health**, with
severity, occurrences, first/last seen and a **Mark reviewed** action. Critical
findings are emailed to administrators (throttled by
`INTEGRITY_ALERT_THROTTLE_MINUTES`) and are not hidden by review.

**Investigating a tamper finding:** preserve the evidence first. Do not edit
the row, delete the finding, or "fix" the hash. Export the affected backup,
note the finding id and timestamps, compare the audit row with the manifest's
`audit_chain_head`, then restore from the newest backup known to predate the
change. Record the decision in the incident log.

## 9. Passphrase custody and rotation

- Minimum 12 characters; use a long office passphrase, not a user password.
- Keep it out of the repository, chat, tickets and screenshots.
- Printed copies: one in the office safe, one off-site. The USB alone is not
  enough because it does not contain the passphrase.
- There is **no automated re-encryption**. Changing `BACKUP_PASSPHRASE` only
  affects new backups; old packages still need the old passphrase. Keep every
  old passphrase for as long as its backups are retained, or verify and
  re-create the backups under the new passphrase before retiring the old one.
- If the passphrase is suspected compromised: create a new full backup with a
  new passphrase, copy it offline, verify it, then retire old packages and
  their passphrases according to records policy.

## 10. Limits

- The local disk is a single point of failure until a remote disk or USB copy
  exists; configure `BACKUP_DISKS` or run `backup:export-usb` regularly.
- Remote uploads are whole-package PUTs with three attempts per disk; there is no resumable remote upload.
- The browser upload is chunked, but the server still stages the full package
  temporarily and enforces `BACKUP_MAX_UPLOAD_MB`.
- The scratch restore test needs a privileged MySQL account; without it the
  weekly check fails loudly and the set is not marked restore-tested.
- Restores replace live database/files. They are not selective-record
  recovery and they do not merge.
- The integrity check is tamper **evidence**, not prevention. An attacker with
  root and the passphrase can rewrite both data and hashes.
- This system does not replace provider snapshots (Render/MySQL) or an
  off-site disaster-recovery plan.
