<?php

namespace App\Services\Backup;

use App\Models\StoredFile;
use Illuminate\Support\Facades\Storage;
use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;
use RuntimeException;

/**
 * A ledger of every application-managed upload and its SHA-256.
 *
 * New writes are recorded immediately. Existing deployments establish a
 * baseline once (`baseline()`), after which missing, modified and unknown
 * files are distinguishable. Scanning and hashing are streamed; no file is
 * loaded into memory.
 */
class FileLedger
{
    /**
     * @return array<string, mixed>
     */
    public function record(string $disk, string $path, ?string $subjectType = null, ?int $subjectId = null): array
    {
        $absolute = $this->absolute($disk, $path);
        if (! is_file($absolute)) {
            throw new RuntimeException("Cannot ledger missing file [{$disk}:{$path}].");
        }

        $values = [
            'size_bytes' => filesize($absolute),
            'sha256' => hash_file('sha256', $absolute),
            'mime' => function_exists('mime_content_type') ? (@mime_content_type($absolute) ?: null) : null,
            'subject_type' => $subjectType,
            'subject_id' => $subjectId,
        ];

        return StoredFile::updateOrCreate(
            ['disk' => $disk, 'path' => $path],
            $values,
        )->toArray();
    }

    public function forget(string $disk, string $path): void
    {
        StoredFile::query()->where('disk', $disk)->where('path', $path)->delete();
    }

    public function baseline(): int
    {
        $count = 0;

        foreach ($this->scan() as $file) {
            $values = [
                'size_bytes' => $file['size'],
                'sha256' => hash_file('sha256', $file['absolute']),
                'mime' => function_exists('mime_content_type') ? (@mime_content_type($file['absolute']) ?: null) : null,
            ];

            StoredFile::updateOrCreate(
                ['disk' => $file['disk'], 'path' => $file['path']],
                $values,
            );
            $count++;
        }

        return $count;
    }

    /**
     * @return array{checked: int, missing: list<array<string,mixed>>, modified: list<array<string,mixed>>, unknown: list<array<string,mixed>>}
     */
    public function check(): array
    {
        $missing = [];
        $modified = [];
        $checked = 0;

        foreach (StoredFile::query()->orderBy('id')->cursor() as $record) {
            // Older baselines recorded the nested secure disk twice: once as
            // `local:secure/...` and once as `secure:...`. Only the secure row
            // is canonical; the local alias would inflate every count.
            if ($record->disk === 'local' && str_starts_with((string) $record->path, 'secure/')) {
                continue;
            }

            $checked++;
            $absolute = $this->absolute($record->disk, $record->path);

            if (! is_file($absolute)) {
                $missing[] = ['disk' => $record->disk, 'path' => $record->path];
                continue;
            }

            if ((int) $record->size_bytes !== (int) filesize($absolute)
                || ! hash_equals($record->sha256, hash_file('sha256', $absolute) ?: '')) {
                $modified[] = ['disk' => $record->disk, 'path' => $record->path];
            }
        }

        $known = StoredFile::query()->get(['disk', 'path'])
            ->mapWithKeys(fn (StoredFile $file): array => [$this->absolute($file->disk, $file->path) => true])
            ->all();

        $unknown = [];
        foreach ($this->scan() as $file) {
            if (! isset($known[$file['absolute']])) {
                $unknown[] = ['disk' => $file['disk'], 'path' => $file['path']];
            }
        }

        return compact('checked', 'missing', 'modified', 'unknown');
    }

    /**
     * @return list<array{disk:string,path:string,absolute:string,size:int}>
     */
    public function scan(): array
    {
        $files = [];
        $roots = [
            'local' => Storage::disk('local')->path(''),
            'secure' => Storage::disk('secure')->path(''),
            'public' => Storage::disk('public')->path(''),
        ];

        foreach ($roots as $disk => $root) {
            if (! is_dir($root)) {
                continue;
            }

            $iterator = new RecursiveIteratorIterator(
                new RecursiveDirectoryIterator($root, RecursiveDirectoryIterator::SKIP_DOTS),
                RecursiveIteratorIterator::LEAVES_ONLY,
            );

            foreach ($iterator as $file) {
                if (! $file->isFile() || $file->isLink()) {
                    continue;
                }

                $absolute = str_replace('\\', '/', $file->getPathname());
                $root = str_replace('\\', '/', $root);
                $rootPrefix = rtrim($root, '/').'/';

                // The secure disk is nested inside the local disk. Scan it once,
                // under its own disk name, so an upload is never "unknown" under
                // two different keys.
                if ($disk === 'local' && str_starts_with($absolute, $rootPrefix.'secure/')) {
                    continue;
                }

                if ($this->excluded($absolute)) {
                    continue;
                }

                $path = ltrim(substr($absolute, strlen($root)), '/');
                $files[] = [
                    'disk' => $disk,
                    'path' => $path,
                    'absolute' => $absolute,
                    'size' => (int) $file->getSize(),
                ];
            }
        }

        return $files;
    }

    public function count(): int
    {
        return StoredFile::query()->count();
    }

    public function absolute(string $disk, string $path): string
    {
        $root = Storage::disk($disk)->path('');
        $root = str_replace('\\', '/', $root);

        return rtrim($root, '/').'/'.ltrim(str_replace('\\', '/', $path), '/');
    }

    private function excluded(string $absolute): bool
    {
        foreach ((array) config('cvo.backup.excluded_paths', []) as $excluded) {
            $excluded = str_replace('\\', '/', (string) $excluded);
            if ($absolute === $excluded || str_starts_with($absolute, $excluded.'/')) {
                return true;
            }
        }

        return false;
    }
}
