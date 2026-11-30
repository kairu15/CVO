<?php

namespace App\Http\Controllers;

use App\Jobs\IntegrityCheckJob;
use App\Jobs\RestoreBackupJob;
use App\Jobs\RunBackupJob;
use App\Models\BackupSet;
use App\Models\BackupUpload;
use App\Models\IntegrityFinding;
use App\Models\User;
use App\Services\AuditLogger;
use App\Services\Backup\BackupService;
use App\Services\Backup\BackupSettings;
use App\Services\Backup\IntegrityService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use ZipArchive;

/**
 * Admin-only backup/recovery API. The actual dump and restore work runs on
 * the queue; this controller only validates, schedules and reports. Passwords
 * and passphrases are never echoed or logged.
 */
class BackupController extends Controller
{
    public function __construct(
        private readonly BackupService $backups,
        private readonly BackupSettings $settings,
        private readonly IntegrityService $integrity,
        private readonly AuditLogger $audit,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $sets = BackupSet::query()->latest('id')->paginate(min(100, max(5, (int) $request->integer('per_page', 25))));
        $findings = IntegrityFinding::query()
            ->when($request->boolean('unreviewed'), fn ($q) => $q->whereNull('reviewed_at'))
            ->latest('last_seen_at')->limit(50)->get();

        return response()->json([
            'data' => [
                'status' => $this->backups->status(),
                'sets' => collect($sets->items())->map(fn (BackupSet $set): array => $this->backups->serialize($set))->all(),
                'meta' => [
                    'current_page' => $sets->currentPage(),
                    'last_page' => $sets->lastPage(),
                    'per_page' => $sets->perPage(),
                    'total' => $sets->total(),
                ],
                'integrity' => $this->integrity->summary(),
                'findings' => $findings->map(fn (IntegrityFinding $finding): array => $this->finding($finding))->all(),
                'checklist' => $this->checklist(),
            ],
        ]);
    }

    public function run(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'type' => ['required', Rule::in([BackupSet::TYPE_FULL, BackupSet::TYPE_DATABASE, BackupSet::TYPE_FILES])],
        ]);

        $set = $this->backups->queue($validated['type'], 'manual', $request->user());
        RunBackupJob::dispatch($set->id, $set->type, 'manual', $request->user()->id);

        return response()->json(['data' => $this->backups->serialize($set->fresh())], 202);
    }

    public function show(BackupSet $backup): JsonResponse
    {
        return response()->json(['data' => $this->backups->serialize($backup)]);
    }

    public function download(BackupSet $backup): BinaryFileResponse
    {
        $path = $this->backups->offlinePath($backup);
        abort_unless($path !== null && is_file($path), 404, 'No offline package is available for this set.');

        $name = $backup->set_id.'.cvobak';

        $this->audit->log(request()->user(), 'exported', $backup, ['format' => 'cvobak', 'set_id' => $backup->set_id]);

        return response()->download($path, $name, [
            'Content-Type' => 'application/octet-stream',
            'X-Backup-SHA256' => (string) $backup->checksum,
        ]);
    }

    public function verify(Request $request, BackupSet $backup): JsonResponse
    {
        $restoreTest = $request->boolean('restore_test');

        return response()->json(['data' => $this->backups->verify($backup, $restoreTest, $request->user())]);
    }

    public function keep(Request $request, BackupSet $backup): JsonResponse
    {
        $validated = $request->validate(['kept' => ['required', 'boolean']]);
        $backup->forceFill(['kept' => $validated['kept']])->save();
        $this->audit->log($request->user(), 'backup_settings_updated', $backup, [
            'set_id' => $backup->set_id,
            'kept' => $validated['kept'],
        ]);

        return response()->json(['data' => $this->backups->serialize($backup->fresh())]);
    }

    public function destroy(Request $request, BackupSet $backup): JsonResponse
    {
        $request->validate([
            'password' => ['required', 'string'],
            'confirmation' => ['required', Rule::in(['DELETE'])],
        ]);

        abort_unless(Hash::check($request->string('password'), $request->user()->password), 422, 'The password is incorrect.');

        $this->backups->delete($backup, $request->user());

        return response()->json(['data' => ['deleted' => true]]);
    }

    public function restore(Request $request, BackupSet $backup): JsonResponse
    {
        $validated = $request->validate([
            'password' => ['required', 'string'],
            'confirmation' => ['required', Rule::in(['RESTORE'])],
            'database' => ['sometimes', 'boolean'],
            'files' => ['sometimes', 'boolean'],
            'dry_run' => ['sometimes', 'boolean'],
        ]);

        abort_unless(Hash::check((string) $validated['password'], $request->user()->password), 422, 'The password is incorrect.');

        $database = (bool) ($validated['database'] ?? true);
        $files = (bool) ($validated['files'] ?? true);

        if (! $database && ! $files) {
            abort(422, 'Choose the database, the files, or both.');
        }

        if (($validated['dry_run'] ?? false) === true) {
            return response()->json(['data' => $this->backups->restore($backup, $database, $files, true, $request->user())]);
        }

        RestoreBackupJob::dispatch($backup->id, $database, $files, $request->user()->id);

        return response()->json([
            'data' => ['queued' => true, 'set_id' => $backup->set_id, 'database' => $database, 'files' => $files],
        ], 202);
    }

    public function runIntegrity(Request $request): JsonResponse
    {
        IntegrityCheckJob::dispatch($request->user()->id);

        return response()->json(['data' => ['queued' => true]], 202);
    }

    public function findings(Request $request): JsonResponse
    {
        $query = IntegrityFinding::query()->latest('last_seen_at');
        if ($request->boolean('unreviewed')) {
            $query->whereNull('reviewed_at');
        }
        $rows = $query->paginate(min(100, max(5, (int) $request->integer('per_page', 25))));

        return response()->json([
            'data' => collect($rows->items())->map(fn (IntegrityFinding $finding): array => $this->finding($finding))->all(),
            'meta' => [
                'current_page' => $rows->currentPage(),
                'last_page' => $rows->lastPage(),
                'per_page' => $rows->perPage(),
                'total' => $rows->total(),
            ],
        ]);
    }

    public function review(Request $request, IntegrityFinding $finding): JsonResponse
    {
        return response()->json(['data' => $this->finding($this->integrity->review($finding, $request->user()))]);
    }

    public function settings(): JsonResponse
    {
        return response()->json(['data' => $this->settings->values() + ['passphrase_set' => $this->backups->configured()]]);
    }

    public function updateSettings(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'schedule_enabled' => ['sometimes', 'boolean'],
            'keep_daily' => ['sometimes', 'integer', 'min:1', 'max:365'],
            'keep_weekly' => ['sometimes', 'integer', 'min:0', 'max:104'],
            'keep_monthly' => ['sometimes', 'integer', 'min:0', 'max:120'],
            'disks' => ['sometimes', 'array'],
            'disks.*' => ['string', Rule::in(array_keys((array) config('filesystems.disks', [])))],
            'full_cron' => ['sometimes', 'string', 'max:80', $this->cronRule()],
            'database_cron' => ['sometimes', 'string', 'max:80', $this->cronRule()],
        ]);

        $this->settings->save($validated);
        $this->audit->log($request->user(), 'backup_settings_updated', null, ['keys' => array_keys($validated)]);

        return response()->json(['data' => $this->settings->values() + ['passphrase_set' => $this->backups->configured()]]);
    }

    public function uploadInit(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'filename' => ['required', 'string', 'max:255', 'ends_with:.cvobak'],
            'size' => ['required', 'integer', 'min:1', 'max:'.(((int) config('cvo.backup.max_upload_mb')) * 1024 * 1024)],
        ]);

        $id = (string) Str::uuid();
        $relative = 'uploads/'.Str::uuid()->toString().'.part';
        $absolute = $this->backups->basePath().'/'.$relative;
        File::ensureDirectoryExists(dirname($absolute), 0700);
        if (! touch($absolute)) {
            abort(500, 'Unable to create an upload staging file.');
        }
        chmod($absolute, 0600);

        BackupUpload::create([
            'upload_id' => $id,
            'user_id' => $request->user()->id,
            'original_name' => $validated['filename'],
            'expected_bytes' => $validated['size'],
            'status' => 'uploading',
            'temp_path' => $relative,
        ]);

        return response()->json(['data' => [
            'upload_id' => $id,
            'chunk_bytes' => ((int) config('cvo.backup.chunk_mb')) * 1024 * 1024,
        ]], 201);
    }

    public function uploadChunk(Request $request, string $upload): JsonResponse
    {
        $row = BackupUpload::query()->where('upload_id', $upload)->where('user_id', $request->user()->id)->firstOrFail();
        abort_unless($row->status === 'uploading', 422, 'This upload is no longer accepting chunks.');

        $request->validate([
            'offset' => ['required', 'integer', 'min:0'],
            'chunk' => ['required', 'file', 'max:12288'],
        ]);

        $chunk = $request->file('chunk');
        $size = (int) $chunk->getSize();
        if ((int) $request->integer('offset') !== (int) $row->received_bytes) {
            abort(422, 'Upload chunk offset does not match the server.');
        }
        if ($row->received_bytes + $size > $row->expected_bytes) {
            abort(422, 'Upload is larger than the declared size.');
        }

        $target = $this->backups->basePath().'/'.$row->temp_path;
        $input = fopen($chunk->getRealPath(), 'rb');
        $output = fopen($target, 'ab');
        if ($input === false || $output === false) {
            abort(500, 'Unable to stage the upload chunk.');
        }
        stream_copy_to_stream($input, $output);
        fclose($input);
        fclose($output);

        $row->forceFill(['received_bytes' => $row->received_bytes + $size])->save();

        return response()->json(['data' => ['received_bytes' => (int) $row->received_bytes]]);
    }

    public function uploadComplete(Request $request, string $upload): JsonResponse
    {
        $row = BackupUpload::query()->where('upload_id', $upload)->where('user_id', $request->user()->id)->firstOrFail();
        abort_unless($row->status === 'uploading', 422, 'This upload was already completed.');

        $path = $this->backups->basePath().'/'.$row->temp_path;
        if ((int) $row->received_bytes !== (int) $row->expected_bytes || ! is_file($path)) {
            abort(422, 'The upload is incomplete.');
        }

        $zip = new ZipArchive();
        if ($zip->open($path) !== true) {
            @unlink($path);
            $row->delete();
            abort(422, 'The uploaded file is not a valid .cvobak package.');
        }
        $header = $zip->getFromName('header.json');
        $zip->close();
        if ($header === false || (json_decode($header, true)['format'] ?? null) !== 'cvo-backup/1') {
            @unlink($path);
            $row->delete();
            abort(422, 'The uploaded file is not a compatible CVO backup.');
        }

        try {
            $set = $this->backups->importPackage($path, $request->user(), $row->original_name);
            @unlink($path);
            $row->delete();

            return response()->json(['data' => $set], 201);
        } catch (\Throwable $e) {
            @unlink($path);
            $row->forceFill(['status' => 'failed', 'error' => mb_substr($e->getMessage(), 0, 500)])->save();
            throw $e;
        }
    }

    /**
     * @return array<string, mixed>
     */
    /** Reject a saved expression the scheduler could never run. */
    private function cronRule(): \Closure
    {
        return function (string $attribute, mixed $value, \Closure $fail): void {
            try {
                \Cron\CronExpression::factory((string) $value);
            } catch (\Throwable) {
                $fail('The '.$attribute.' value is not a valid five-field cron expression.');
            }
        };
    }

    private function finding(IntegrityFinding $finding): array
    {
        return [
            'id' => $finding->id,
            'check_name' => $finding->check_name,
            'severity' => $finding->severity,
            'title' => $finding->title,
            'detail' => $finding->detail,
            'context' => $finding->context,
            'occurrences' => $finding->occurrences,
            'first_seen_at' => $finding->first_seen_at?->toIso8601String(),
            'last_seen_at' => $finding->last_seen_at?->toIso8601String(),
            'reviewed_at' => $finding->reviewed_at?->toIso8601String(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function checklist(): array
    {
        $lastUsb = \App\Models\ActivityLog::query()->where('action', 'backup_exported_usb')->latest('id')->first();

        return [
            'passphrase' => $this->backups->configured(),
            'remote_target' => count(array_diff($this->settings->disks(), ['local'])) > 0,
            'verified_backup' => BackupSet::query()->where('status', BackupSet::STATUS_VERIFIED)->exists(),
            'restore_tested' => BackupSet::query()->whereNotNull('verified_at')->get()->contains(fn (BackupSet $set): bool => ! empty($set->manifest['restore_test']['ok'] ?? false)),
            'usb_copy' => $lastUsb !== null,
        ];
    }
}
