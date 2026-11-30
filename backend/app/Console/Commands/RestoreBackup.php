<?php

namespace App\Console\Commands;

use App\Models\BackupSet;
use App\Services\Backup\BackupService;
use Illuminate\Console\Command;
use Throwable;

class RestoreBackup extends Command
{
    protected $signature = 'backup:restore {set : Set id, database id, or path to a .cvobak package} {--database : Restore the database} {--files : Restore uploaded files} {--dry-run : Show what would change without touching live data}';

    protected $description = 'Guarded restore from a verified backup set, including a bare-metal .cvobak import';

    public function handle(BackupService $backups): int
    {
        $reference = (string) $this->argument('set');
        if (is_file($reference)) {
            try {
                $imported = $backups->importPackage($reference, null, basename($reference));
                $this->info('Imported '.$imported['set_id'].' from '.basename($reference).'.');
                $set = BackupSet::find($imported['id']);
            } catch (Throwable $e) {
                $this->error($e->getMessage());

                return self::FAILURE;
            }
        } else {
            $set = BackupSet::query()
                ->where('set_id', $reference)
                ->orWhere('id', $reference)
                ->first();
        }

        if (! $set) {
            $this->error('Backup set not found.');

            return self::FAILURE;
        }

        $database = (bool) $this->option('database');
        $files = (bool) $this->option('files');
        if (! $database && ! $files) {
            $database = $files = true;
        }

        try {
            $result = $backups->restore($set, $database, $files, (bool) $this->option('dry-run'), null);
            $this->line(json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

            return self::SUCCESS;
        } catch (Throwable $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }
    }
}
