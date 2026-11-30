<?php

namespace App\Console\Commands;

use App\Models\BackupSet;
use App\Services\Backup\BackupService;
use Illuminate\Console\Command;
use Throwable;

class RunBackup extends Command
{
    protected $signature = 'backup:run {--type=full : full, database or files} {--no-upload : Keep only the verified local copy}';

    protected $description = 'Create, encrypt, verify and retain a CVO backup set';

    public function handle(BackupService $backups): int
    {
        $type = (string) $this->option('type');
        if (! in_array($type, [BackupSet::TYPE_FULL, BackupSet::TYPE_DATABASE, BackupSet::TYPE_FILES], true)) {
            $this->error('--type must be full, database or files.');

            return self::FAILURE;
        }

        try {
            $set = $backups->run($type, 'cli', null, null, ! $this->option('no-upload'));
            $this->info("Backup {$set['set_id']} created and verified ({$set['size_bytes']} bytes).");

            return self::SUCCESS;
        } catch (Throwable $e) {
            $this->error($e->getMessage());
            $backups->alertFailure('backup-run', $e->getMessage());

            return self::FAILURE;
        }
    }
}
