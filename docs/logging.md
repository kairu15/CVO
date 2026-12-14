# API logging (Loki + Alloy + Grafana)

The API writes **one JSON line per event to a local file**. A small container
(Alloy) reads that file and pushes it to Loki. Grafana reads Loki.

PHP never talks to Loki, so a slow or stopped Loki cannot slow down a request.
If the logging stack is down, the API keeps writing its own file as usual.

| Piece | Job | Memory limit |
| --- | --- | --- |
| Laravel | Writes `storage/logs/api-YYYY-MM-DD.log` | — |
| Alloy | Tails the file, pushes to Loki | 128 MB |
| Loki | Stores 7 days on local disk | 512 MB |
| Grafana | Shows the log and the dashboard | 384 MB |

All pinned versions: `grafana/loki:3.6.2`, `grafana/alloy:v1.22.1`,
`grafana/grafana:13.3.3`.

---

## 1. Start it (development)

```bash
# 1. Add the two Grafana variables to .env (they are never committed)
#    GRAFANA_ADMIN_USER=admin
#    GRAFANA_ADMIN_PASSWORD=<a long password you choose>

# 2. Start the normal stack with the logging overlay
docker compose -f docker-compose.yml -f docker-compose.logging.yml up -d --build

# 3. Open Grafana
#    http://localhost:3000   → Dashboards → CVO → "CVO API — logs & latency"
```

Loki is reachable only on `127.0.0.1:3100` (this machine). Grafana is reachable
only on `127.0.0.1:3000`. Neither is published to the network.

### Production

```bash
docker compose --env-file .env.production \
  -f docker-compose.prod.yml -f docker-compose.logging.prod.yml up -d --build
```

In production Alloy reads the `app_logs` volume, and Loki publishes no port at
all. Reach Grafana with an SSH tunnel:

```bash
ssh -L 3000:127.0.0.1:3000 user@server   # then http://localhost:3000
```

---

## 2. What gets logged

### The access log (one line per API request)

`app/Http/Middleware/LogApiRequests.php`, prepended to the `api` group:

| Field | Example | Notes |
| --- | --- | --- |
| `message` | `request.completed` | also `request.slow`, `request.rejected`, `request.failed` |
| `context.method` | `GET` | |
| `context.path` | `/api/v1/beneficiaries` | never the query string |
| `context.status` | `200` | |
| `context.duration_ms` | `42.83` | measured with `hrtime` |
| `context.user_id` | `3` | `null` when not signed in |
| `context.request_id` | `019bc…` | also returned as `X-Request-ID` |

Level by status:

| Status | Level | Message |
| --- | --- | --- |
| 5xx | `ERROR` | `request.failed` |
| 4xx | `WARNING` | `request.rejected` |
| 2xx/3xx over `LOG_SLOW_REQUEST_MS` | `WARNING` | `request.slow` |
| 2xx/3xx | `INFO` | `request.completed` |

Request bodies, headers, cookies, passwords, tokens and file contents are never
logged. `/up` (the health check) is skipped.

### Trace one request

Every log line written during the request carries the same `request_id`:

```logql
{app="cvo-api"} | json | context_request_id = "019bc1e0-..."
```

### Failed logins

`app/Services/Auth/AuthService.php` writes `auth.failed_login` with a `reason`
(`unknown_account`, `bad_password`, `email_unverified`) and the `user_id` when
there is one. The database audit trail is unchanged and stays the record of
truth.

---

## 3. Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `LOG_CHANNEL` | `stack` | unchanged |
| `LOG_STACK` | `json` (with the overlay) | the JSON file channel |
| `LOG_LEVEL` | `info` (with the overlay) | use `warning` to keep only problems |
| `LOG_DAILY_DAYS` | `7` | rotated files kept on disk |
| `LOG_REQUESTS` | `true` | turn the per-request line off |
| `LOG_SLOW_REQUEST_MS` | `1000` | what counts as "slow" |
| `LOG_ENV` | `local` / `production` | the `env` label in Loki |
| `GRAFANA_ADMIN_USER` | `admin` | Grafana login |
| `GRAFANA_ADMIN_PASSWORD` | — (required) | Grafana password, never committed |
| `GRAFANA_PORT` | `3000` | host port, loopback only |
| `LOKI_PORT` | `3100` | host port, development only |

Files:

```text
backend/config/logging.php                 json channel + request_logs settings
backend/app/Http/Middleware/LogApiRequests.php
backend/bootstrap/app.php                  registers the middleware
deploy/logging/loki/loki-config.yml        retention, limits, compactor
deploy/logging/alloy/config.alloy          tail → Loki, label rules
deploy/logging/grafana/…                   data source + dashboard
docker-compose.logging.yml                 development overlay
docker-compose.logging.prod.yml            production overlay
```

### Labels

Only **low-cardinality** labels exist: `app`, `env`, `level`, `channel`.
User id, request id, path and duration are JSON fields, not labels —
a label per user or per URL is what makes Loki slow and expensive.

### Retention

7 days (`168h`). Change both `retention_period` and
`reject_old_samples_max_age` in `loki-config.yml` to `336h` for 14 days, then
restart Loki.

---

## 4. Queries (LogQL)

Paste these in Grafana → Explore.

```logql
# Errors in the last hour
{app="cvo-api", level="ERROR"} | json

# Errors from the last hour, as a count
sum(count_over_time({app="cvo-api", level="ERROR"} [1h]))

# Slow requests over 1 second
{app="cvo-api"} | json | context_duration_ms > 1000

# Slow requests per minute
sum(count_over_time({app="cvo-api"} | json | context_duration_ms > 1000 [1m]))

# Failed logins
{app="cvo-api"} |= "auth.failed_login" | json

# Failed logins per hour, by reason
sum by (context_reason) (count_over_time({app="cvo-api"} |= "auth.failed_login" [1h]))

# 5xx responses by endpoint
sum by (context_path) (count_over_time({app="cvo-api"} | json | context_status >= 500 [1h]))

# The p95 duration of each endpoint
quantile_over_time(0.95, {app="cvo-api"} | json | unwrap context_duration_ms [1h]) by (context_path)

# Everything that happened in one request
{app="cvo-api"} | json | context_request_id = "<id from the X-Request-ID header>"
```

---

## 5. Verify that it works

```bash
# 1. Make an API request
curl -i http://localhost:8005/up
curl -i http://localhost:8005/api/v1/beneficiaries   # 401 is fine, it logs

# 2. The JSON line is on disk
docker compose exec backend tail -n 3 storage/logs/api-$(date +%F).log

# 3. Loki received it (wait ~15 s; Alloy re-scans the directory)
curl -sG http://127.0.0.1:3100/loki/api/v1/query \
  --data-urlencode 'query={app="cvo-api"}' \
  --data-urlencode 'limit=5'

# 4. Grafana has it
#    http://localhost:3000 → Explore → Loki → Run query
```

If step 2 works but step 3 does not, the problem is Alloy or Loki:

```bash
docker compose -f docker-compose.yml -f docker-compose.logging.yml \
  logs --tail=50 alloy
docker compose -f docker-compose.yml -f docker-compose.logging.yml \
  logs --tail=50 loki
```

Check resource use:

```bash
docker stats --no-stream cvo-loki-1 cvo-alloy-1 cvo-grafana-1
```

Expected: Loki well under 512 MB, Alloy under 60 MB, Grafana under 300 MB on a
quiet install.

### Response-time check

Logging adds one buffered file write. To measure it yourself:

```bash
# with the overlay running
for i in $(seq 1 30); do
  curl -s -o /dev/null -w '%{time_total}\n' http://localhost:8005/api/v1/beneficiaries
done

# now turn the access line off and compare
#   add LOG_REQUESTS=false to .env, restart the backend, run the loop again
```

Both runs should land in the same millisecond range. The line is written after
the response is built, so it cannot add latency to the response itself.

---

## 6. Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Grafana shows "Data source connected, but no labels" | No log file yet | Make one API request; wait 15 s |
| Grafana says `No data` and Alloy logs "permission denied" | Log directory not readable by Alloy | `chmod -R a+r backend/storage/logs` |
| Alloy logs `connection refused` | Loki is not up yet | It retries; check `docker compose ps loki` |
| Log lines are plain text, not JSON | Overlay not used | Start with `-f docker-compose.logging.yml` |
| Dashboard empty after an upgrade | Data source `uid` changed | Keep `uid: cvo-loki` in `provisioning/datasources/loki.yml` |
| Disk fills up | Retention not enforced | `docker compose logs loki \| grep compactor`; check `retention_period` |
| `LOG_STACK=json` set but `api-*.log` missing | `storage/logs` not writable | `docker compose exec backend ls -la storage/logs` |

Grafana itself stores its own users in `grafana_data`. Changing
`GRAFANA_ADMIN_PASSWORD` after the first start does not reset an existing
admin password — use the Grafana UI, or remove the volume on a fresh install.

---

## 7. Rollback

Stop using the overlay. Nothing else needs to change:

```bash
# development
docker compose -f docker-compose.yml -f docker-compose.logging.yml down
docker compose up -d

# production
docker compose --env-file .env.production \
  -f docker-compose.prod.yml -f docker-compose.logging.prod.yml down
docker compose --env-file .env.production -f docker-compose.prod.yml up -d
```

The API returns to `LOG_STACK=single` (or whatever `.env` says) and keeps
writing `storage/logs/laravel.log`. The old file is never deleted by this
setup.

Remove the stored data when you no longer need it:

```bash
docker volume rm cvo_loki_data cvo_alloy_data cvo_grafana_data
# production volume names use the cvo-prod_ prefix
```

The code change is also reversible on its own: remove `LogApiRequests` from
`bootstrap/app.php` and the `json` channel from `config/logging.php`. No
existing channel, route or controller behaviour depends on them.

---

## 8. Render (managed hosting)

Render free web services cannot run extra containers, so this stack is for the
self-hosted server. On Render, point `LOG_STACK` at `stderr` and use Render's
own log stream, or run this compose file on a small VPS and set
`LOG_CHANNEL`/`LOG_STACK` there. The Laravel side needs no change either way:
it only writes a local file or a stream.
