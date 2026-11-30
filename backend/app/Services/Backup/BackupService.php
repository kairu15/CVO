<?php

namespace App\Services\Backup;

use App\Mail\BackupFailureMail;
use App\Models\BackupSet;
use App\Models\User;
use App\Services\AuditLogger;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Throwable;
use ZipArchive;

/**
 * Build, verify, retain, upload and restore encrypted backup sets.
 *
 * A set is a directory containing encrypted parts and an encrypted manifest.
 * Plaintext dumps/archives exist only in a 0600 temp directory for the length
 * of the operation and are deleted in `finally`. The offline `.cvobak` is a
 * zip of those already-encrypted parts, so it is safe to copy to a USB drive
 * even though the zip container itself is not encrypted.
 */
class BackupService
{
    private const FORMAT = 'cvo-backup/1';

    public function __construct(
        private readonly BackupCipher $cipher,
        private readonly DatabaseSnapshot $database,
        private readonly FileArchive $files,
        private readonly AuditLogger $audit,
        private readonly BackupSettings $settings,
    ) {}

    public function configured(): bool
    {
        return mb_strlen((string) config('cvo.backup.passphrase')) >= 12;
    }

    public function newSetId(): string
    {
        return 'cvo-backup-'.now()->format('Y-m-d-His').'-'.bin2hex(random_bytes(3));
    }

    /**
     * @return array<string, mixed>
     */
    public function status(): array
    {
        $settings = $this->settings->values();
        $latest = BackupSet::query()->latest('id')->first();
        $lastVerified = BackupSet::query()->whereNotNull('verified_at')->latest('verified_at')->first();
        $path = $this->basePath();
        $free = is_dir($path) ? @disk_free_space($path) : @disk_free_space(storage_path('app'));

        return [
            'configured' => $this->configured(),
            'schedule_enabled' => $settings['schedule_enabled'],
            'last_backup' => $latest ? $this->serialize($latest) : null,
            'last_verified' => $lastVerified ? $this->serialize($lastVerified) : null,
            'next_run' => $this->nextRun(),
            'free_bytes' => $free === false ? null : (int) $free,
            'min_free_bytes' => ((int) config('cvo.backup.min_free_mb')) * 1024 * 1024,
            'disks' => $this->configuredDisks(),
            'retention' => $this->settings->retention(),
            'settings' => [
                'schedule_enabled' => $settings['schedule_enabled'],
                'full_cron' => $settings['full_cron'],
                'database_cron' => $settings['database_cron'],
                'keep_daily' => $settings['keep_daily'],
                'keep_weekly' => $settings['keep_weekly'],
                'keep_monthly' => $settings['keep_monthly'],
                'disks' => $this->configuredDisks(),
                'passphrase_set' => $this->configured(),
            ],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function serialize(BackupSet $set): array
    {
        $manifest = is_array($set->manifest) ? $set->manifest : [];

        return [
            'id' => $set->id,
            'set_id' => $set->set_id,
            'type' => $set->type,
            'status' => $set->status,
            'size_bytes' => (int) $set->size_bytes,
            'checksum' => $set->checksum,
            'kept' => (bool) $set->kept,
            'encrypted' => (bool) $set->encrypted,
            'created_at' => $set->created_at?->toIso8601String(),
            'completed_at' => $set->completed_at?->toIso8601String(),
            'verified_at' => $set->verified_at?->toIso8601String(),
            'uploaded_targets' => $set->uploaded_targets ?? [],
            'trigger' => $set->trigger,
            'error' => $set->error,
            'manifest' => [
                'app_version' => $manifest['app_version'] ?? null,
                'migration_batch' => $manifest['migration_batch'] ?? null,
                'database' => isset($manifest['database']) ? [
                    'row_counts' => $manifest['database']['row_counts'] ?? [],
                    'bytes' => $manifest['database']['bytes'] ?? null,
                ] : null,
                'files' => isset($manifest['files']) ? [
                    'file_count' => $manifest['files']['file_count'] ?? 0,
                    'bytes' => $manifest['files']['bytes'] ?? 0,
                ] : null,
                'audit_chain_head' => $manifest['audit_chain_head'] ?? null,
                'restore_test' => $manifest['restore_test'] ?? null,
            ],
            'downloadable' => $this->offlinePath($set) !== null && is_file($this->offlinePath($set)),
        ];
    }

    /**
     * Queue-ready creation: insert the pending row first so the UI can poll it.
     */
    public function queue(string $type, string $trigger, ?User $actor): BackupSet
    {
        $this->assertType($type);

        return BackupSet::create([
            'set_id' => $this->newSetId(),
            'type' => $type,
            'status' => BackupSet::STATUS_PENDING,
            'disk' => 'local',
            'path' => '',
            'trigger' => $trigger,
            'created_by' => $actor?->id,
            'encrypted' => true,
        ]);
    }

    /**
     * Create a set synchronously. Used by the job, artisan command and tests.
     *
     * @return array<string, mixed>
     */
    public function run(string $type, string $trigger = 'manual', ?User $actor = null, ?BackupSet $set = null, bool $upload = true): array
    {
        $this->assertType($type);
        $this->assertPassphrase();
        $this->assertSpace();

        $set ??= $this->queue($type, $trigger, $actor);
        $set->forceFill([
            'status' => BackupSet::STATUS_RUNNING,
            'started_at' => now(),
            'error' => null,
        ])->save();

        $dir = $this->setDirectory($set);
        $temp = $this->tempDirectory();
        $manifestPath = null;
        $offline = null;

        try {
            File::ensureDirectoryExists($dir, 0700);
            File::ensureDirectoryExists($temp, 0700);

            $parts = [];
            $database = null;

            if ($type !== BackupSet::TYPE_FILES) {
                $dump = $temp.'/database.sql';
                $this->database->dumpTo($dump);
                $encrypted = $dir.'/database.sql.enc';
                $parts['database'] = [
                    'file' => 'database.sql.enc',
                    'sha256' => $this->cipher->encryptFile($dump, $encrypted, $this->passphrase()),
                    'bytes' => filesize($encrypted),
                ];
                $database = [
                    'row_counts' => $this->database->rowCounts(),
                    'migration_batch' => $this->database->migrationBatch(),
                    'bytes' => filesize($dump),
                ];
                @unlink($dump);
            }

            $fileInfo = null;
            if ($type !== BackupSet::TYPE_DATABASE) {
                $zip = $temp.'/files.zip';
                $archive = $this->files->create($zip);
                $encrypted = $dir.'/files.zip.enc';
                $parts['files'] = [
                    'file' => 'files.zip.enc',
                    'sha256' => $this->cipher->encryptFile($zip, $encrypted, $this->passphrase()),
                    'bytes' => filesize($encrypted),
                ];
                $fileInfo = [
                    'file_count' => $archive['files'],
                    'bytes' => $archive['bytes'],
                ];
                @unlink($zip);
            }

            $manifest = [
                'format' => self::FORMAT,
                'set_id' => $set->set_id,
                'type' => $type,
                'created_at' => now()->toIso8601String(),
                'app_version' => (string) config('cvo.backup.app_version'),
                'migration_batch' => $this->database->migrationBatch(),
                'trigger' => $trigger,
                'created_by' => $actor ? ['id' => $actor->id, 'name' => $actor->name] : null,
                'database' => $database,
                'files' => $fileInfo,
                'parts' => $parts,
                'audit_chain_head' => $this->database->latestAuditHash(),
                'restore_test' => null,
            ];

            $manifestPlain = $dir.'/manifest.json';
            file_put_contents($manifestPlain, json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
            chmod($manifestPlain, 0600);
            $manifestPath = $dir.'/manifest.json.enc';
            $manifestChecksum = $this->cipher->encryptFile($manifestPlain, $manifestPath, $this->passphrase());
            @unlink($manifestPlain);
            $manifest['manifest_sha256'] = $manifestChecksum;

            $offline = $this->createOfflinePackage($set, $dir, $parts, $manifest);
            $set->forceFill([
                'status' => BackupSet::STATUS_COMPLETED,
                'path' => $this->relativePath($dir),
                'size_bytes' => $this->directorySize($dir),
                'checksum' => $offline['sha256'],
                'manifest' => $manifest,
                'completed_at' => now(),
            ])->save();

            $this->audit->log($actor, 'backup_created', $set, [
                'set_id' => $set->set_id,
                'type' => $type,
                'trigger' => $trigger,
            ]);

            $this->verify($set, false, $actor);

            if ($upload) {
                $this->upload($set, $actor);
            }

            $this->prune($actor);

            return $this->serialize($set->fresh());
        } catch (Throwable $e) {
            $set->forceFill([
                'status' => BackupSet::STATUS_FAILED,
                'error' => mb_substr($e->getMessage(), 0, 2000),
                'completed_at' => now(),
            ])->save();
            $this->audit->log($actor, 'backup_failed', $set, ['set_id' => $set->set_id, 'error' => mb_substr($e->getMessage(), 0, 300)]);
            throw $e;
        } finally {
            File::deleteDirectory($temp);
            if ($manifestPath && is_file($dir.'/manifest.json')) {
                @unlink($dir.'/manifest.json');
            }
        }
    }

    /**
     * Decrypt and checksum every part. With `$restoreTest`, restore the dump
     * into a throwaway database and compare manifest row counts.
     *
     * @return array<string, mixed>
     */
    public function verify(BackupSet $set, bool $restoreTest = false, ?User $actor = null): array
    {
        $dir = $this->absoluteSetDirectory($set);
        $manifest = $this->readManifest($dir);
        $this->assertManifest($manifest, $set->set_id);

        foreach (($manifest['parts'] ?? []) as $part) {
            $path = $dir.'/'.$part['file'];
            if (! is_file($path)) {
                throw new RuntimeException("Backup part [{$part['file']}] is missing.");
            }
            if (filesize($path) !== (int) $part['bytes']) {
                throw new RuntimeException("Backup part [{$part['file']}] has the wrong size.");
            }
            if (! hash_equals((string) $part['sha256'], $this->cipher->checksum($path))) {
                throw new RuntimeException("Backup part [{$part['file']}] failed its checksum.");
            }
        }

        $offline = $this->offlinePath($set);
        if ($offline && is_file($offline)) {
            $checksum = $this->cipher->checksum($offline);
            if ($set->checksum && ! hash_equals($set->checksum, $checksum)) {
                throw new RuntimeException('The offline package failed its checksum.');
            }
        }

        $restore = $manifest['restore_test'] ?? null;
        if ($restoreTest && isset($manifest['parts']['database'])) {
            $temp = $this->tempDirectory();
            File::ensureDirectoryExists($temp, 0700);
            try {
                $dump = $temp.'/database.sql';
                $this->cipher->decryptFile($dir.'/'.$manifest['parts']['database']['file'], $dump, $this->passphrase());
                $restore = $this->database->restoreTest($dump, $manifest['database']['row_counts'] ?? []);
                if (! ($restore['ok'] ?? false)) {
                    throw new RuntimeException('Restore test failed: '.($restore['message'] ?? 'row counts differ'));
                }
                $restore['tested_at'] = now()->toIso8601String();
                $manifest['restore_test'] = $restore;
                $set->manifest = $manifest;
            } finally {
                File::deleteDirectory($temp);
            }
        }

        $set->forceFill([
            'status' => BackupSet::STATUS_VERIFIED,
            'verified_at' => now(),
            'manifest' => $manifest,
            'error' => null,
        ])->save();

        $this->audit->log($actor, 'backup_verified', $set, [
            'set_id' => $set->set_id,
            'restore_test' => $restoreTest,
            'verified' => true,
        ]);

        return $this->serialize($set->fresh());
    }

    /**
     * Email administrators about a failed backup/verify/restore. Never throws:
     * a mail outage must not hide the underlying failure or take down the
     * scheduled task.
     */
    public function alertFailure(string $label, string $reason): void
    {
        try {
            $emails = User::query()->where('role', 'admin')->pluck('email')->filter()->all();
            if ($emails === []) {
                return;
            }

            Mail::to($emails)->send(new BackupFailureMail(
                $label,
                mb_substr($reason, 0, 1500),
                now()->setTimezone((string) config('cvo.backup.timezone', 'Asia/Manila'))->toDayDateTimeString(),
            ));
        } catch (Throwable) {
            // In-app status and logs already retain the failure.
        }
    }

    public function verifyLatest(bool $restoreTest = true): ?array
    {
        $set = BackupSet::query()->whereNotNull('verified_at')->latest('verified_at')->first()
            ?? BackupSet::query()->where('status', BackupSet::STATUS_COMPLETED)->latest('id')->first();

        return $set ? $this->verify($set, $restoreTest, null) : null;
    }

    /**
     * @return array<string, mixed>
     */
    public function restore(BackupSet $set, bool $database, bool $files, bool $dryRun, ?User $actor): array
    {
        if (! $database && ! $files) {
            throw new RuntimeException('Choose database, files or both.');
        }

        $dir = $this->absoluteSetDirectory($set);
        $manifest = $this->readManifest($dir);
        $this->assertManifest($manifest, $set->set_id);

        $beforeDatabase = $database ? $this->database->rowCounts() : null;
        $beforeFiles = $files ? $this->fileStats() : null;
        $afterDatabase = $manifest['database']['row_counts'] ?? null;
        $afterFiles = isset($manifest['files']) ? [
            'files' => $manifest['files']['file_count'] ?? 0,
            'bytes' => $manifest['files']['bytes'] ?? 0,
        ] : null;

        if ($dryRun) {
            return [
                'dry_run' => true,
                'set_id' => $set->set_id,
                'database' => $database ? ['before' => $beforeDatabase, 'after' => $afterDatabase] : null,
                'files' => $files ? ['before' => $beforeFiles, 'after' => $afterFiles] : null,
                'would_take_safety_backup' => true,
            ];
        }

        if (! $this->configured()) {
            throw new RuntimeException('BACKUP_PASSPHRASE is not configured; restore cannot decrypt the set.');
        }

        $lock = Cache::lock('cvo-backup-restore', 1800);
        if (! $lock->get()) {
            throw new RuntimeException('Another restore is already running.');
        }

        $temp = $this->tempDirectory();
        $oldRoots = [];
        $setRow = $set->getAttributes();
        $safetyRow = null;

        try {
            $safety = $this->run(BackupSet::TYPE_FULL, 'pre_restore', $actor, null, false);
            $safetyRow = BackupSet::query()->where('set_id', $safety['set_id'])->first()?->getAttributes();
            File::ensureDirectoryExists($temp, 0700);

            if ($database) {
                $dump = $temp.'/database.sql';
                $this->cipher->decryptFile($dir.'/'.$manifest['parts']['database']['file'], $dump, $this->passphrase());
            }

            if ($files) {
                $zip = $temp.'/files.zip';
                $this->cipher->decryptFile($dir.'/'.$manifest['parts']['files']['file'], $zip, $this->passphrase());
                $this->files->extract($zip, $temp.'/files');
            }

            $set->forceFill(['status' => BackupSet::STATUS_RESTORING])->save();
            Artisan::call('down', ['--render' => 'errors::503']);

            try {
                if ($database) {
                    $this->database->restoreFrom($temp.'/database.sql');
                    // The dump contains the backup history from BEFORE this
                    // restore. Its auto-increment ids can collide with the set
                    // and safety rows, silently repointing them at an older
                    // package. Re-assert both rows by set_id after the dump.
                    $this->restoreBackupRows($setRow, $safetyRow);
                }
                if ($files) {
                    $oldRoots = $this->files->applyRestore($temp.'/files');
                }

                Artisan::call('migrate', ['--force' => true]);
                Artisan::call('cache:clear');
                Artisan::call('config:clear');
                Artisan::call('route:clear');
                Artisan::call('view:clear');
            } finally {
                Artisan::call('up');
            }

            $this->files->removeOldRoots($oldRoots);

            if ($database) {
                $this->restoreBackupRows($setRow, $safetyRow);
            } else {
                $set->forceFill([
                    'status' => BackupSet::STATUS_RESTORED,
                    'error' => null,
                ])->save();
            }
            $set = BackupSet::query()->where('set_id', $set->set_id)->first() ?? $set;

            $this->audit->log($actor, 'backup_restored', $set, [
                'set_id' => $set->set_id,
                'database' => $database,
                'files' => $files,
                'safety_backup' => $safety['set_id'] ?? null,
            ]);

            return [
                'dry_run' => false,
                'set_id' => $set->set_id,
                'database' => $database,
                'files' => $files,
                'safety_backup' => $safety['set_id'] ?? null,
            ];
        } finally {
            if (Artisan::call('up') !== 0) {
                // Best effort; the app must not be left in maintenance.
            }
            File::deleteDirectory($temp);
            $lock->release();
        }
    }

    /**
     * Re-insert the set being restored and its safety backup after a database
     * dump has replaced the backup history. updateOrInsert is keyed on set_id
     * (never the dump's auto-increment id), so it cannot overwrite an older
     * package row that happens to share an id.
     *
     * @param  array<string, mixed>  $setRow
     * @param  array<string, mixed>|null  $safetyRow
     */
    private function restoreBackupRows(array $setRow, ?array $safetyRow): void
    {
        $rows = [$setRow];
        if ($safetyRow !== null) {
            $safetyRow['status'] = BackupSet::STATUS_VERIFIED;
            $safetyRow['error'] = null;
            $rows[] = $safetyRow;
        }

        foreach ($rows as $row) {
            unset($row['id']);
            $row['updated_at'] = $row['updated_at'] ?? now();
            DB::table('backup_sets')->updateOrInsert(['set_id' => $row['set_id']], $row);
        }

        DB::table('backup_sets')->where('set_id', $setRow['set_id'])->update([
            'status' => BackupSet::STATUS_RESTORED,
            'error' => null,
            'updated_at' => now(),
        ]);
    }

    /**
     * Copy the newest verified set's offline package to a mounted path and
     * verify the copy byte-for-byte.
     *
     * @return array<string, mixed>
     */
    public function exportToUsb(string $path): array
    {
        $set = BackupSet::query()->where('status', BackupSet::STATUS_VERIFIED)->latest('verified_at')->first();
        if (! $set) {
            throw new RuntimeException('No verified backup set is available.');
        }

        $source = $this->offlinePath($set);
        if (! $source || ! is_file($source)) {
            throw new RuntimeException('The offline package is missing; run backup:verify first.');
        }

        $name = basename($source);
        $targetDirectory = rtrim($path, '/\\');
        if (! is_dir($targetDirectory) && ! mkdir($targetDirectory, 0775, true) && ! is_dir($targetDirectory)) {
            throw new RuntimeException('The USB path is not writable.');
        }
        $target = $targetDirectory.DIRECTORY_SEPARATOR.$name;

        if (! copy($source, $target)) {
            throw new RuntimeException('Unable to copy the backup to the USB path.');
        }

        $sourceHash = $this->cipher->checksum($source);
        $targetHash = $this->cipher->checksum($target);
        if (! hash_equals($sourceHash, $targetHash)) {
            @unlink($target);
            throw new RuntimeException('USB copy checksum verification failed.');
        }

        $this->audit->log(null, 'backup_exported_usb', $set, [
            'set_id' => $set->set_id,
            'checksum' => $targetHash,
            'bytes' => filesize($target),
        ]);

        return ['path' => $target, 'sha256' => $targetHash, 'bytes' => filesize($target), 'set_id' => $set->set_id];
    }

    /**
     * Delete a set through the guarded API/retention path. The caller has
     * already performed confirmation; this method handles files + audit.
     */
    public function delete(BackupSet $set, ?User $actor, string $reason = 'manual'): void
    {
        if ($set->kept) {
            throw new RuntimeException('This set is marked keep; unkeep it before deleting.');
        }

        $this->removeSetFiles($set);

        $this->audit->log($actor, 'backup_deleted', $set, [
            'set_id' => $set->set_id,
            'reason' => $reason,
        ]);

        $set->delete();
    }

    /**
     * Keep the newest N daily/weekly/monthly full sets, all kept sets, and a
     * hard floor of three. Database-only sets from the last 7 days are kept.
     */
    public function prune(?User $actor = null): array
    {
        $retention = $this->settings->retention();
        $sets = BackupSet::query()
            ->whereIn('status', [BackupSet::STATUS_VERIFIED, BackupSet::STATUS_COMPLETED])
            ->orderByDesc('created_at')->orderByDesc('id')->get();

        if ($sets->count() <= (int) $retention['floor']) {
            return ['deleted' => 0];
        }

        $keep = [];
        foreach ($sets->take((int) $retention['floor']) as $set) {
            $keep[$set->id] = true;
        }
        foreach ($sets->where('kept', true) as $set) {
            $keep[$set->id] = true;
        }

        $daily = $weekly = $monthly = [];
        foreach ($sets->where('type', BackupSet::TYPE_FULL) as $set) {
            $day = $set->created_at->toDateString();
            $week = $set->created_at->format('o-W');
            $month = $set->created_at->format('Y-m');

            if (! isset($daily[$day]) && count($daily) < (int) $retention['daily']) {
                $daily[$day] = true;
                $keep[$set->id] = true;
            }
            if (! isset($weekly[$week]) && count($weekly) < (int) $retention['weekly']) {
                $weekly[$week] = true;
                $keep[$set->id] = true;
            }
            if (! isset($monthly[$month]) && count($monthly) < (int) $retention['monthly']) {
                $monthly[$month] = true;
                $keep[$set->id] = true;
            }
        }

        $databaseCutoff = now()->subDays(7);
        foreach ($sets->where('type', BackupSet::TYPE_DATABASE) as $set) {
            if ($set->created_at->gte($databaseCutoff)) {
                $keep[$set->id] = true;
            }
        }

        $deleted = 0;
        foreach ($sets as $set) {
            if (! isset($keep[$set->id])) {
                $this->removeSetFiles($set);
                $this->audit->log($actor, 'backup_deleted', $set, [
                    'set_id' => $set->set_id,
                    'reason' => 'retention',
                ]);
                $set->delete();
                $deleted++;
            }
        }

        return ['deleted' => $deleted];
    }

    /**
     * Accept a completed `.cvobak` upload and register it as a set.
     *
     * @return array<string, mixed>
     */
    public function importPackage(string $zipPath, ?User $actor, string $originalName): array
    {
        $dir = $this->basePath().'/imports/'.bin2hex(random_bytes(5));
        File::ensureDirectoryExists($dir, 0700);

        try {
            $extracted = $this->extractPackage($zipPath, $dir);
            $manifest = $this->readManifest($dir);
            $this->assertManifest($manifest, $manifest['set_id'] ?? null);

            $set = BackupSet::query()->where('set_id', $manifest['set_id'])->first();
            if ($set) {
                throw new RuntimeException('This backup set is already imported.');
            }

            $this->verifyImportedParts($dir, $manifest);

            $set = BackupSet::create([
                'set_id' => $manifest['set_id'],
                'type' => $manifest['type'],
                'status' => BackupSet::STATUS_VERIFIED,
                'disk' => 'local',
                'path' => $this->relativePath($dir),
                'size_bytes' => filesize($zipPath),
                'checksum' => $this->cipher->checksum($zipPath),
                'encrypted' => true,
                'manifest' => $manifest,
                'trigger' => 'uploaded',
                'created_by' => $actor?->id,
                'started_at' => now(),
                'completed_at' => now(),
                'verified_at' => now(),
            ]);

            // Keep a copy of the uploaded package next to its parts so it can
            // be downloaded again or copied to USB. Never move or delete the
            // caller's source: it may be the only copy on a USB stick.
            $offline = $dir.'/'.$set->set_id.'.cvobak';
            if (! @copy($zipPath, $offline)) {
                throw new RuntimeException('Unable to store the imported backup package.');
            }

            $this->audit->log($actor, 'backup_uploaded', $set, [
                'set_id' => $set->set_id,
                'filename' => $originalName,
                'bytes' => $set->size_bytes,
            ]);

            return $this->serialize($set->fresh());
        } catch (Throwable $e) {
            // The source may be the only offline copy; leave it untouched.
            // The HTTP upload path cleans its own staging file.
            File::deleteDirectory($dir);
            throw $e;
        }
    }

    public function offlinePath(BackupSet $set): ?string
    {
        $dir = $this->absoluteSetDirectory($set);
        $candidate = $dir.'/'.$set->set_id.'.cvobak';

        return is_file($candidate) ? $candidate : null;
    }

    public function absoluteSetDirectory(BackupSet $set): string
    {
        if ($set->path) {
            return $this->basePath().'/'.ltrim(str_replace('\\', '/', $set->path), '/');
        }

        return $this->basePath().'/sets/'.$set->set_id;
    }

    public function basePath(): string
    {
        return (string) config('cvo.backup.storage_path', storage_path('app/backups'));
    }

    public function passphrase(): string
    {
        return (string) config('cvo.backup.passphrase');
    }

    private function setDirectory(BackupSet $set): string
    {
        return $this->basePath().'/sets/'.$set->set_id;
    }

    private function tempDirectory(): string
    {
        return $this->basePath().'/tmp/'.bin2hex(random_bytes(8));
    }

    private function assertType(string $type): void
    {
        if (! in_array($type, [BackupSet::TYPE_FULL, BackupSet::TYPE_DATABASE, BackupSet::TYPE_FILES], true)) {
            throw new RuntimeException('Unknown backup type.');
        }
    }

    private function assertPassphrase(): void
    {
        if (! $this->configured()) {
            throw new RuntimeException('BACKUP_PASSPHRASE is not set (minimum 12 characters). Backups are disabled rather than stored unencrypted.');
        }
    }

    private function assertSpace(): void
    {
        $base = $this->basePath();
        File::ensureDirectoryExists($base, 0700);
        $free = @disk_free_space($base);
        $minimum = ((int) config('cvo.backup.min_free_mb')) * 1024 * 1024;

        if ($free !== false && $free < $minimum) {
            throw new RuntimeException('Not enough free disk space for a safe backup (minimum '.config('cvo.backup.min_free_mb').' MiB).');
        }
    }

    private function createOfflinePackage(BackupSet $set, string $dir, array $parts, array $manifest): array
    {
        $path = $dir.'/'.$set->set_id.'.cvobak';
        $zip = new ZipArchive();
        if ($zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            throw new RuntimeException('Unable to create the offline backup package.');
        }

        try {
            $zip->addFromString('header.json', json_encode([
                'format' => self::FORMAT,
                'set_id' => $set->set_id,
                'created_at' => $manifest['created_at'],
                'type' => $manifest['type'],
                'encrypted' => true,
            ], JSON_PRETTY_PRINT));
            foreach ($parts as $part) {
                $zip->addFile($dir.'/'.$part['file'], $part['file']);
            }
            $zip->addFile($dir.'/manifest.json.enc', 'manifest.json.enc');
        } finally {
            $zip->close();
        }

        return ['sha256' => $this->cipher->checksum($path), 'path' => $path, 'bytes' => filesize($path)];
    }

    /**
     * @return array<string, mixed>
     */
    private function readManifest(string $dir): array
    {
        $encrypted = $dir.'/manifest.json.enc';
        if (! is_file($encrypted)) {
            throw new RuntimeException('The backup manifest is missing.');
        }

        $temp = tempnam(sys_get_temp_dir(), 'cvo-manifest-');
        if ($temp === false) {
            throw new RuntimeException('Unable to create a temporary manifest file.');
        }

        try {
            $this->cipher->decryptFile($encrypted, $temp, $this->passphrase());
            $manifest = json_decode((string) file_get_contents($temp), true, 512, JSON_THROW_ON_ERROR);
            if (! is_array($manifest)) {
                throw new RuntimeException('The backup manifest is invalid.');
            }

            return $manifest;
        } catch (\JsonException $e) {
            throw new RuntimeException('The backup manifest is invalid JSON.', 0, $e);
        } finally {
            @unlink($temp);
        }
    }

    private function assertManifest(array $manifest, ?string $setId): void
    {
        if (($manifest['format'] ?? null) !== self::FORMAT || ! isset($manifest['set_id'])) {
            throw new RuntimeException('This file is not a compatible CVO backup.');
        }
        if ($setId !== null && $manifest['set_id'] !== $setId) {
            throw new RuntimeException('The backup manifest id does not match the requested set.');
        }
    }

    private function extractPackage(string $zipPath, string $destination): void
    {
        $zip = new ZipArchive();
        if ($zip->open($zipPath) !== true) {
            throw new RuntimeException('The uploaded file is not a valid .cvobak package.');
        }

        try {
            $header = $zip->getFromName('header.json');
            if ($header === false || (json_decode($header, true)['format'] ?? null) !== self::FORMAT) {
                throw new RuntimeException('The uploaded package has no compatible CVO backup header.');
            }
            if ($zip->locateName('manifest.json.enc') === false) {
                throw new RuntimeException('The uploaded package is missing its encrypted manifest.');
            }
            if (! $zip->extractTo($destination)) {
                throw new RuntimeException('Unable to unpack the uploaded backup.');
            }
        } finally {
            $zip->close();
        }
    }

    private function verifyImportedParts(string $dir, array $manifest): void
    {
        foreach (($manifest['parts'] ?? []) as $part) {
            $path = $dir.'/'.$part['file'];
            if (! is_file($path) || ! hash_equals((string) $part['sha256'], $this->cipher->checksum($path))) {
                throw new RuntimeException("Uploaded part [{$part['file']}] failed verification.");
            }
        }
        $offlineManifest = $dir.'/manifest.json.enc';
        if (! hash_equals((string) ($manifest['manifest_sha256'] ?? ''), $this->cipher->checksum($offlineManifest))) {
            // Older sets did not record the manifest checksum; the authenticated
            // encryption still protects it. Do not reject valid old packages.
            if (isset($manifest['manifest_sha256'])) {
                throw new RuntimeException('The uploaded manifest failed verification.');
            }
        }
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    private function upload(BackupSet $set, ?User $actor): void
    {
        $targets = [];
        $source = $this->offlinePath($set);
        if (! $source) {
            return;
        }

        foreach ($this->configuredDisks() as $disk) {
            if ($disk === 'local') {
                $targets[] = ['disk' => 'local', 'ok' => true, 'path' => $this->relativePath($source)];

                continue;
            }

            $target = 'cvo-backups/'.$set->set_id.'/'.$set->set_id.'.cvobak';
            $lastError = null;

            // Three attempts per disk: transient S3/network failures should not
            // leave a verified local backup without its off-server copy. The
            // local set remains valid either way and the result is recorded.
            for ($attempt = 1; $attempt <= 3; $attempt++) {
                try {
                    $stream = fopen($source, 'rb');
                    $ok = $stream !== false && Storage::disk($disk)->put($target, $stream);
                    if (is_resource($stream)) {
                        fclose($stream);
                    }
                    if (! $ok) {
                        throw new RuntimeException('Remote disk rejected the upload.');
                    }
                    $targets[] = ['disk' => $disk, 'ok' => true, 'path' => $target, 'attempts' => $attempt];
                    $this->audit->log($actor, 'backup_uploaded_remote', $set, ['disk' => $disk, 'path' => $target]);
                    $lastError = null;
                    break;
                } catch (Throwable $e) {
                    if (isset($stream) && is_resource($stream)) {
                        fclose($stream);
                    }
                    $lastError = $e;
                    if ($attempt < 3) {
                        usleep(500000);
                    }
                }
            }

            if ($lastError !== null) {
                $targets[] = [
                    'disk' => $disk,
                    'ok' => false,
                    'error' => mb_substr($lastError->getMessage(), 0, 300),
                    'attempts' => 3,
                ];
            }
        }

        $set->forceFill(['uploaded_targets' => $targets])->save();
    }

    /**
     * @return list<string>
     */
    private function configuredDisks(): array
    {
        $disks = $this->settings->disks();
        $disks = array_values(array_unique(array_merge(['local'], $disks)));

        return array_values(array_filter($disks, fn (string $disk): bool => $disk === 'local' || array_key_exists($disk, config('filesystems.disks', []))));
    }

    private function removeSetFiles(BackupSet $set): void
    {
        $dir = $this->absoluteSetDirectory($set);
        if (is_dir($dir)) {
            File::deleteDirectory($dir);
        }

        foreach (($set->uploaded_targets ?? []) as $target) {
            if (($target['disk'] ?? 'local') !== 'local' && ! empty($target['path'])) {
                try {
                    Storage::disk($target['disk'])->delete($target['path']);
                } catch (Throwable) {
                    // The local copy is already gone; a stale remote object is
                    // reported by the next integrity/status check, not a reason
                    // to keep a broken local row.
                }
            }
        }
    }

    private function relativePath(string $absolute): string
    {
        return str_replace('\\', '/', ltrim(substr($absolute, strlen($this->basePath())), '/'));
    }

    private function directorySize(string $dir): int
    {
        $size = 0;
        $iterator = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS));
        foreach ($iterator as $file) {
            if ($file->isFile()) {
                $size += $file->getSize();
            }
        }

        return $size;
    }

    /**
     * @return array{files: int, bytes: int}
     */
    private function fileStats(): array
    {
        $files = 0;
        $bytes = 0;
        foreach ((array) config('cvo.backup.file_roots', []) as $root) {
            if (! is_dir($root)) {
                continue;
            }
            $iterator = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($root, \FilesystemIterator::SKIP_DOTS));
            foreach ($iterator as $file) {
                if (! $file->isFile() || $this->isExcluded($file->getPathname())) {
                    continue;
                }
                $files++;
                $bytes += $file->getSize();
            }
        }

        return ['files' => $files, 'bytes' => $bytes];
    }

    private function isExcluded(string $path): bool
    {
        $path = str_replace('\\', '/', $path);
        foreach ((array) config('cvo.backup.excluded_paths', []) as $excluded) {
            $excluded = str_replace('\\', '/', (string) $excluded);
            if ($path === $excluded || str_starts_with($path, $excluded.'/')) {
                return true;
            }
        }

        return false;
    }

    private function nextRun(): ?string
    {
        if (! $this->settings->enabled()) {
            return null;
        }

        $settings = $this->settings->values();
        $timezone = (string) config('cvo.backup.timezone', 'Asia/Manila');
        $next = null;

        foreach ([$settings['full_cron'], $settings['database_cron']] as $cron) {
            try {
                $candidate = \Cron\CronExpression::factory($cron)
                    ->getNextRunDate(now()->toDateTimeString(), 0, false, $timezone);
                if ($next === null || $candidate->getTimestamp() < $next->getTimestamp()) {
                    $next = $candidate;
                }
            } catch (\Throwable) {
                // An invalid saved expression is rejected by updateSettings();
                // never let status() fail because of legacy data.
            }
        }

        return $next?->setTimezone(new \DateTimeZone($timezone))->format(DATE_ATOM);
    }
}
