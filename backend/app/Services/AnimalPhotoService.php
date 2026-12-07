<?php

namespace App\Services;

use App\Models\Animal;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use RuntimeException;

/**
 * One managed photograph per animal, stored privately.
 *
 * The pipeline, in order:
 *
 *  1. DECODE   — the bytes are re-read through GD, so a file that merely
 *                claims to be an image fails here rather than being stored.
 *                Re-encoding also drops EXIF (GPS, device serials, embedded
 *                thumbnails) that animal photos from a phone routinely carry.
 *  2. RESIZE   — the master is capped at 2000px on its long edge (sharp
 *                enough for the detail view, not a 12MP camera dump), and a
 *                480px thumbnail is generated for map popups and cards.
 *  3. ENCODE   — WebP when this PHP/GD build supports it, JPEG otherwise.
 *                WebP keeps quality high at a much smaller size; the stored
 *                MIME is reported so the API serves the right content type.
 *  4. STORE    — private `secure` disk, server-generated random filename in a
 *                per-animal directory. Neither the client's filename nor its
 *                extension participates in the path (no traversal).
 *  5. CLEAN UP — replacing or removing a photo deletes the previous files,
 *                but only when no other animal row still references them.
 *
 * Nothing here reads or writes a public webroot, and no method returns a
 * storage path to an HTTP caller.
 */
class AnimalPhotoService
{
    /** Long-edge cap for the image opened in the animal detail view. */
    private const MASTER_MAX_EDGE = 2000;

    /** Long-edge cap for map popups and record cards. */
    private const THUMB_MAX_EDGE = 480;

    private const JPEG_QUALITY = 88;

    private const WEBP_QUALITY = 85;

    /**
     * Store (or replace) an animal's photograph.
     *
     * @throws ValidationException when the upload cannot be decoded as an image
     */
    public function store(Animal $animal, UploadedFile $file): Animal
    {
        $source = $this->decode($file);

        try {
            $master = $this->encode($source, self::MASTER_MAX_EDGE);
            $thumbnail = $this->encode($source, self::THUMB_MAX_EDGE);

            $directory = "animal-photos/{$animal->id}";
            $masterPath = $this->put($directory, $master['bytes'], $master['extension']);
            $thumbPath = $this->put($directory, $thumbnail['bytes'], $thumbnail['extension']);
        } finally {
            imagedestroy($source);
        }

        $previous = array_values(array_unique(array_filter([
            $animal->photo_path,
            $animal->photo_thumb_path,
        ])));

        try {
            // The controller writes one bespoke `animal_photo_uploaded` row;
            // skip the trait's generic diff so the private storage paths are
            // never copied into the audit trail (and there is only one row).
            $animal->skipNextAudit()->forceFill([
                'photo_path' => $masterPath,
                'photo_thumb_path' => $thumbPath,
                'photo_mime' => $master['mime'],
                'photo_width' => $master['width'],
                'photo_height' => $master['height'],
                'photo_updated_at' => now(),
            ])->save();
        } catch (\Throwable $e) {
            // The row did not take the new paths: remove the orphaned bytes
            // rather than leaving files no animal points at.
            $this->deleteBytes($masterPath);
            $this->deleteBytes($thumbPath);

            throw $e;
        }

        foreach ($previous as $path) {
            $this->forgetIfUnreferenced($path);
        }

        return $animal->refresh();
    }

    /** Remove the photograph and every derivative; the animal row remains. */
    public function delete(Animal $animal): Animal
    {
        $previous = array_values(array_unique(array_filter([
            $animal->photo_path,
            $animal->photo_thumb_path,
        ])));

        // As above: the controller's `animal_photo_deleted` row is the record;
        // the private paths stay out of the generic diff.
        $animal->skipNextAudit()->forceFill([
            'photo_path' => null,
            'photo_thumb_path' => null,
            'photo_mime' => null,
            'photo_width' => null,
            'photo_height' => null,
            'photo_updated_at' => null,
        ])->save();

        foreach ($previous as $path) {
            $this->forgetIfUnreferenced($path);
        }

        return $animal->refresh();
    }

    /** @return \GdImage */
    private function decode(UploadedFile $file)
    {
        $contents = @file_get_contents($file->getRealPath());
        $image = $contents !== false ? @imagecreatefromstring($contents) : false;

        if ($image === false) {
            throw ValidationException::withMessages([
                'image' => 'The uploaded file is not a valid image.',
            ]);
        }

        return $image;
    }

    /**
     * Re-encode one derivative at or below the given long-edge cap.
     *
     * @param  \GdImage  $source
     * @return array{bytes: string, extension: string, mime: string, width: int, height: int}
     */
    private function encode($source, int $maxEdge): array
    {
        $sourceWidth = imagesx($source);
        $sourceHeight = imagesy($source);

        $scale = min(1, $maxEdge / max($sourceWidth, $sourceHeight));
        $width = max(1, (int) round($sourceWidth * $scale));
        $height = max(1, (int) round($sourceHeight * $scale));

        $canvas = imagecreatetruecolor($width, $height);

        $webp = $this->supportsWebp();

        if ($webp) {
            // Keep any alpha the source carried; WebP supports it natively.
            imagealphablending($canvas, false);
            imagesavealpha($canvas, true);
            $transparent = imagecolorallocatealpha($canvas, 0, 0, 0, 127);
            imagefilledrectangle($canvas, 0, 0, $width, $height, $transparent);
        } else {
            // JPEG has no alpha: flatten onto white instead of black.
            $white = imagecolorallocate($canvas, 255, 255, 255);
            imagefilledrectangle($canvas, 0, 0, $width, $height, $white);
        }

        imagecopyresampled(
            $canvas,
            $source,
            0,
            0,
            0,
            0,
            $width,
            $height,
            $sourceWidth,
            $sourceHeight,
        );

        ob_start();

        if ($webp) {
            imagewebp($canvas, null, self::WEBP_QUALITY);
            $bytes = ob_get_clean();
            $extension = 'webp';
            $mime = 'image/webp';
        } else {
            imagejpeg($canvas, null, self::JPEG_QUALITY);
            $bytes = ob_get_clean();
            $extension = 'jpg';
            $mime = 'image/jpeg';
        }

        imagedestroy($canvas);

        if (! is_string($bytes) || $bytes === '') {
            throw new RuntimeException('The image could not be encoded.');
        }

        return [
            'bytes' => $bytes,
            'extension' => $extension,
            'mime' => $mime,
            'width' => $width,
            'height' => $height,
        ];
    }

    private function supportsWebp(): bool
    {
        return function_exists('imagewebp') && (imagetypes() & IMG_WEBP) === IMG_WEBP;
    }

    /** Write one encoded file under a server-generated name. */
    private function put(string $directory, string $bytes, string $extension): string
    {
        $path = $directory.'/'.strtolower(Str::random(40)).'.'.$extension;

        if (! Storage::disk('secure')->put($path, $bytes)) {
            throw new RuntimeException('The image could not be stored.');
        }

        try {
            app(\App\Services\Backup\FileLedger::class)->record('secure', $path);
        } catch (\Throwable $e) {
            // A ledger problem must not discard a validated upload; the next
            // integrity scan reports the file as unknown.
            report($e);
        }

        return $path;
    }

    /**
     * Delete a previous file only when no animal row still points at it.
     * A replacement on the same animal has already cleared its own pointers,
     * so this is what prevents deleting a file another record adopted.
     */
    private function forgetIfUnreferenced(string $path): void
    {
        $stillReferenced = Animal::withTrashed()
            ->where('photo_path', $path)
            ->orWhere('photo_thumb_path', $path)
            ->exists();

        if ($stillReferenced) {
            return;
        }

        $this->deleteBytes($path);

        try {
            app(\App\Services\Backup\FileLedger::class)->forget('secure', $path);
        } catch (\Throwable $e) {
            report($e);
        }
    }

    private function deleteBytes(string $path): void
    {
        Storage::disk('secure')->delete($path);
    }
}
