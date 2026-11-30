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

class RunBackupJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 1;

    public int $timeout = 1800;

    public function __construct(
        public readonly int $backupSetId,
        public readonly string $type,
        public readonly string $trigger,
        public readonly ?int $actorId = null,
    ) {}

    /**
     * @return array<int, object>
     */
    public function middleware(): array
    {
        return [(new WithoutOverlapping('cvo-backup-run'))->expireAfter(1800)];
    }

    public function handle(BackupService $backups): void
    {
        $set = BackupSet::find($this->backupSetId);
        if (! $set) {
            return;
        }

        try {
            $backups->run($this->type, $this->trigger, $this->actorId ? User::find($this->actorId) : null, $set, true);
        } catch (Throwable $e) {
            // BackupService already marked the row failed and audited it; this
            // keeps the queue/job failure visible in production logs too.
            // Failures before a set exists (disk space, passphrase) also alert.
            $backups->alertFailure($set->set_id, $e->getMessage());
            report($e);
            throw $e;
        }
    }
}
