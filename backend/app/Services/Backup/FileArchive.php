<?php

namespace App\Services\Backup;

use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;
use RuntimeException;
use ZipArchive;

/**
 * Archive and restore the two persistent upload roots.
 *
 * `private` includes the `secure` disk (photos, signatures, avatars);
 * `public` holds public documents/other public files. Backup outputs are
 * skipped so a backup never recurses into itself. Entries are prefixed with
 * the root name and zip-slip paths are rejected on extraction.
 */
class FileArchive
{
    /**
     * @return array{zip: string, files: int, bytes: int}
     */
    public function create(string $zipPath): array
    {
        $zip = new ZipArchive();
        if ($zip->open($zipPath, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            throw new RuntimeException('Unable to create the upload archive.');
        }

        $files = 0;
        $bytes = 0;

        try {
            foreach ($this->roots() as $label => $root) {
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

                    $absolute = $file->getPathname();
                    if ($this->excluded($absolute)) {
                        continue;
                    }

                    $relative = str_replace('\\', '/', substr($absolute, strlen($root) + 1));
                    $entry = $label.'/'.$relative;
                    $zip->addFile($absolute, $entry);
                    $files++;
                    $bytes += (int) $file->getSize();
                }
            }

            $zip->addFromString('manifest.txt', json_encode([
                'format' => 'cvo-file-archive/1',
                'created_at' => now()->toIso8601String(),
                'roots' => array_keys($this->roots()),
                'files' => $files,
                'bytes' => $bytes,
            ], JSON_PRETTY_PRINT));
        } finally {
            $zip->close();
        }

        return ['zip' => $zipPath, 'files' => $files, 'bytes' => $bytes];
    }

    public function extract(string $zipPath, string $destination): void
    {
        $zip = new ZipArchive();
        if ($zip->open($zipPath) !== true) {
            throw new RuntimeException('The upload archive is corrupt.');
        }

        try {
            for ($i = 0; $i < $zip->numFiles; $i++) {
                $name = (string) $zip->getNameIndex($i);
                $normalized = str_replace('\\', '/', $name);

                if (str_starts_with($normalized, '/') || str_contains($normalized, '..'.'/') || $normalized === '..') {
                    throw new RuntimeException('The upload archive contains an unsafe path.');
                }

                $target = $destination.'/'.$normalized;
                $parent = dirname($target);
                if (! is_dir($parent) && ! mkdir($parent, 0775, true) && ! is_dir($parent)) {
                    throw new RuntimeException('Unable to create a restore directory.');
                }

                if (str_ends_with($normalized, '/')) {
                    continue;
                }

                $stream = $zip->getStream($name);
                if ($stream === false) {
                    throw new RuntimeException('Unable to read an entry from the upload archive.');
                }

                $out = fopen($target, 'wb');
                if ($out === false) {
                    fclose($stream);
                    throw new RuntimeException('Unable to write a restored upload.');
                }
                stream_copy_to_stream($stream, $out);
                fclose($stream);
                fclose($out);
            }
        } finally {
            $zip->close();
        }
    }

    /**
     * Replace the live roots with extracted copies. The caller has already
     * taken a safety backup; old roots are kept as `.cvo-pre-restore-*` until
     * the operation completes.
     */
    public function applyRestore(string $extracted): array
    {
        $oldPaths = [];

        foreach ($this->roots() as $label => $root) {
            $source = $extracted.'/'.$label;
            if (! is_dir($source)) {
                continue;
            }

            $old = $root.'.cvo-pre-restore-'.now()->format('YmdHis');
            if (is_dir($root) && ! rename($root, $old)) {
                throw new RuntimeException("Unable to move the current {$label} files aside.");
            }

            if (! mkdir($root, 0775, true) && ! is_dir($root)) {
                throw new RuntimeException("Unable to create the restored {$label} directory.");
            }

            $iterator = new RecursiveIteratorIterator(
                new RecursiveDirectoryIterator($source, RecursiveDirectoryIterator::SKIP_DOTS),
                RecursiveIteratorIterator::SELF_FIRST,
            );

            foreach ($iterator as $item) {
                $target = $root.'/'.substr($item->getPathname(), strlen($source) + 1);
                if ($item->isDir()) {
                    if (! is_dir($target)) {
                        mkdir($target, 0775, true);
                    }
                } else {
                    $parent = dirname($target);
                    if (! is_dir($parent)) {
                        mkdir($parent, 0775, true);
                    }
                    copy($item->getPathname(), $target);
                }
            }

            $oldPaths[] = $old;
        }

        return $oldPaths;
    }

    public function removeOldRoots(array $oldPaths): void
    {
        foreach ($oldPaths as $path) {
            if (is_dir($path)) {
                $this->deleteDirectory($path);
            }
        }
    }

    /**
     * @return array<string, string>
     */
    public function roots(): array
    {
        return config('cvo.backup.file_roots', [
            'private' => storage_path('app/private'),
            'public' => storage_path('app/public'),
        ]);
    }

    private function excluded(string $absolute): bool
    {
        $normalized = str_replace('\\', '/', $absolute);

        foreach ((array) config('cvo.backup.excluded_paths', []) as $excluded) {
            $excluded = str_replace('\\', '/', (string) $excluded);
            if ($normalized === $excluded || str_starts_with($normalized, $excluded.'/')) {
                return true;
            }
        }

        return false;
    }

    private function deleteDirectory(string $path): void
    {
        $iterator = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($path, RecursiveDirectoryIterator::SKIP_DOTS),
            RecursiveIteratorIterator::CHILD_FIRST,
        );

        foreach ($iterator as $item) {
            $item->isDir() ? @rmdir($item->getPathname()) : @unlink($item->getPathname());
        }

        @rmdir($path);
    }
}
