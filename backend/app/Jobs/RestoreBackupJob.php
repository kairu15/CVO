<?php

namespace App\Jobs;

use App\Models\BackupSet;
use App\Models\User;
use App\Services\Backup\BackupService;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\Middleware\WithoutOverlapping;
use Illuminate\Queue\SerializesModels;
use Throwable;

class RestoreBackupJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 1;

    public int $timeout = 1800;

    public function __construct(
        public readonly int $backupSetId,
        public readonly bool $database,
        public readonly bool $files,
        public readonly int $actorId,
    ) {}

    public function middleware(): array
    {
        return [(new WithoutOverlapping('cvo-backup-restore'))->expireAfter(1800)];
    }

    public function handle(BackupService $backups): void
    {
        $set = BackupSet::find($this->backupSetId);
        $actor = User::find($this->actorId);
        if (! $set || ! $actor) {
            return;
        }

        try {
            $backups->restore($set, $this->database, $this->files, false, $actor);
        } catch (Throwable $e) {
            $backups->alertFailure($set->set_id, $e->getMessage());
            report($e);
            throw $e;
        }
    }
}
