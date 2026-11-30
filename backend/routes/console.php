<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

/*
 * Smart Alerts (on-system, rule-based).
 *
 * Runs daily at midnight in the application timezone (Asia/Manila — set in
 * config/app.php). Plain SQL aggregation over existing records — no external
 * API, no model, no API key. This only fires when the host's cron calls
 * `php artisan schedule:run` every minute (standard Laravel deployment);
 * locally, `php artisan schedule:work` does the same in a loop. Run it by
 * hand with `php artisan alerts:compute-smart`.
 */
Schedule::command('alerts:compute-smart')->dailyAt('00:30');

/*
 * Archive retention. Households deleted more than
 * config('cvo.archive_retention_days') ago are erased for good (0 disables).
 * Runs in the quiet window after the nightly alert scan.
 */
Schedule::command('archive:purge-expired')->dailyAt('02:30');

/*
 * Backup and evidence integrity. These schedules only exist when enabled;
 * production runs `schedule:run` under supervisord (see
 * docker/supervisord.conf), not just in development.
 *
 * Full backup 02:00, database-only every six hours, a weekly real
 * restore-test, and a nightly integrity walk. Locks prevent overlap and
 * duplicate execution when more than one scheduler is alive.
 */
$backupSettings = app(\App\Services\Backup\BackupSettings::class)->values();

if ($backupSettings['schedule_enabled']) {
    $timezone = (string) config('cvo.backup.timezone', 'Asia/Manila');

    Schedule::command('backup:run --type=full')
        ->cron($backupSettings['full_cron'])
        ->timezone($timezone)
        ->withoutOverlapping(1800)
        ->onOneServer()
        ->runInBackground();

    Schedule::command('backup:run --type=database')
        ->cron($backupSettings['database_cron'])
        ->timezone($timezone)
        ->withoutOverlapping(1800)
        ->onOneServer()
        ->runInBackground();

    Schedule::command('backup:verify --restore-test')
        ->cron((string) config('cvo.backup.verify_cron', '0 3 * * 1'))
        ->timezone($timezone)
        ->withoutOverlapping(1800)
        ->onOneServer()
        ->runInBackground();

    Schedule::command('integrity:check')
        ->cron((string) config('cvo.backup.integrity_cron', '15 2 * * *'))
        ->timezone($timezone)
        ->withoutOverlapping(900)
        ->onOneServer()
        ->runInBackground();
}
