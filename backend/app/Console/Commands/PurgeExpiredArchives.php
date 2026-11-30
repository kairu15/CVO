<?php

namespace App\Console\Commands;

use App\Services\BeneficiaryArchiveService;
use Illuminate\Console\Command;

/**
 * Retention enforcement: permanently delete households that have been in the
 * Archive longer than config('cvo.archive_retention_days').
 *
 * 0 disables automatic deletion. `--dry-run` reports how many would be
 * erased without touching a row; `--days=` overrides the configured window
 * for a one-off run. A real run writes one audit entry per household plus a
 * summary entry, with no authenticated actor (system action).
 */
class PurgeExpiredArchives extends Command
{
    protected $signature = 'archive:purge-expired {--dry-run : Report what would be erased without deleting} {--days= : Override the configured retention window}';

    protected $description = 'Permanently delete archived households older than the retention window';

    public function handle(BeneficiaryArchiveService $archive): int
    {
        $days = $this->option('days') !== null
            ? max(0, (int) $this->option('days'))
            : $archive->retentionDays();

        if ($days === 0) {
            $this->info('Archive retention is disabled (0 days); nothing was purged.');

            return self::SUCCESS;
        }

        $dryRun = (bool) $this->option('dry-run');
        $result = $archive->purgeExpired($days, $dryRun);

        if ($dryRun) {
            $this->info("Would purge {$result['candidates']} household(s) archived more than {$days} day(s) ago.");
        } else {
            $this->info("Purged {$result['done']} of {$result['candidates']} expired household(s) older than {$days} day(s).");

            foreach ($result['failed'] as $failure) {
                $this->warn("Household #{$failure['id']}: {$failure['reason']}");
            }
        }

        return $result['failed'] === [] ? self::SUCCESS : self::FAILURE;
    }
}
