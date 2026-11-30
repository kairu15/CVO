<?php

namespace App\Console\Commands;

use App\Models\BackupSet;
use App\Services\Backup\BackupService;
use Illuminate\Console\Command;
use Throwable;

class VerifyBackup extends Command
{
    protected $signature = 'backup:verify {set? : Set id or database id; defaults to the latest} {--restore-test : Restore into a throwaway schema and compare row counts}';

    protected $description = 'Verify a backup set and optionally perform a real scratch restore test';

    public function handle(BackupService $backups): int
    {
        $set = $this->argument('set')
            ? BackupSet::query()->where('set_id', $this->argument('set'))->orWhere('id', $this->argument('set'))->first()
            : BackupSet::query()->latest('id')->first();

        if (! $set) {
            $this->error('No backup set found.');

            return self::FAILURE;
        }

        try {
            $result = $backups->verify($set, (bool) $this->option('restore-test'), null);
            $this->info("Verified {$result['set_id']} (".($result['manifest']['restore_test']['message'] ?? 'checksums').').');

            return self::SUCCESS;
        } catch (Throwable $e) {
            $this->error($e->getMessage());
            $backups->alertFailure($set->set_id, $e->getMessage());

            return self::FAILURE;
        }
    }
}
