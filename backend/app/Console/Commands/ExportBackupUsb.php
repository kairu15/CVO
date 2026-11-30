<?php

namespace App\Console\Commands;

use App\Services\Backup\BackupService;
use Illuminate\Console\Command;
use Throwable;

class ExportBackupUsb extends Command
{
    protected $signature = 'backup:export-usb {path : Mounted USB/directory to copy the newest verified offline backup into}';

    protected $description = 'Copy the newest verified .cvobak to a mounted drive and verify the checksum';

    public function handle(BackupService $backups): int
    {
        try {
            $result = $backups->exportToUsb((string) $this->argument('path'));
            $this->info("Copied {$result['set_id']} to {$result['path']} (SHA-256 {$result['sha256']}).");

            return self::SUCCESS;
        } catch (Throwable $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }
    }
}
