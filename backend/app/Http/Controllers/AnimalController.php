<?php

namespace App\Http\Controllers;

use App\Http\Requests\StoreAnimalPhotoRequest;
use App\Http\Resources\AnimalProfileResource;
use App\Models\Animal;
use App\Models\AnimalOwnershipEvent;
use App\Services\AnimalPhotoService;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\Response;

/**
 * One animal's profile and its managed photograph.
 *
 * Reads use the same `view_flight_path` capability as the ownership chain and
 * map, so a technician who can see the pin can open its record. Writes use
 * `manage_dispersal`, the capability the shipped matrix grants to both staff
 * roles — the server enforces it, not the hidden button in the SPA.
 *
 * Images are served from the private `secure` disk through authenticated
 * endpoints (never the public webroot and never a raw storage path). The map
 * only ever asks for the thumbnail; the full image is fetched when the profile
 * is opened.
 */
class AnimalController extends Controller
{
    public function __construct(
        private readonly AnimalPhotoService $photos,
        private readonly AuditLogger $audit,
    ) {}

    /** One animal's profile, owner, recorded location and permitted health. */
    public function show(int $animal): AnimalProfileResource
    {
        return new AnimalProfileResource($this->find($animal));
    }

    /** Upload or replace the photograph. */
    public function storePhoto(StoreAnimalPhotoRequest $request, int $animal): JsonResponse
    {
        $record = $this->find($animal);

        $record = $this->photos->store($record, $request->file('image'));

        $this->audit->log(
            $request->user(),
            'animal_photo_uploaded',
            $record,
            ['animal_id' => $record->id],
        );

        return (new AnimalProfileResource($this->find($record->id)))
            ->response()
            ->setStatusCode(Response::HTTP_CREATED);
    }

    /** Remove the photograph; the animal record is untouched. */
    public function destroyPhoto(Request $request, int $animal): Response
    {
        $record = $this->find($animal);

        $hadPhoto = $record->hasPhoto();

        $this->photos->delete($record);

        if ($hadPhoto) {
            $this->audit->log(
                $request->user(),
                'animal_photo_deleted',
                $record,
                ['animal_id' => $record->id],
            );
        }

        return response()->noContent();
    }

    /** The full-size photograph, for the profile view only. */
    public function photo(int $animal): Response
    {
        $record = $this->find($animal);

        abort_unless($record->photo_path !== null, Response::HTTP_NOT_FOUND);

        return $this->fileResponse(
            $record->photo_path,
            $record->photo_mime ?? 'image/jpeg',
        );
    }

    /** The optimized derivative map popups and cards request. */
    public function thumbnail(int $animal): Response
    {
        $record = $this->find($animal);

        $path = $record->photo_thumb_path ?? $record->photo_path;

        abort_unless($path !== null, Response::HTTP_NOT_FOUND);

        $mime = str_ends_with($path, '.webp') ? 'image/webp' : 'image/jpeg';

        return $this->fileResponse($path, $mime);
    }

    /**
     * The animal with exactly the relations the profile resource reads, so the
     * payload cannot fall into an N+1 query.
     */
    private function find(int $animalId): Animal
    {
        return Animal::query()
            ->with([
                'animalType',
                'animalClassification',
                'currentOwner.barangay',
                'ownershipEvents' => fn ($query) => $query
                    ->where('status', AnimalOwnershipEvent::STATUS_ACTIVE)
                    ->orderByDesc('event_date')
                    ->orderByDesc('id')
                    ->limit(1),
            ])
            ->findOrFail($animalId);
    }

    private function fileResponse(string $path, string $mime): Response
    {
        $disk = Storage::disk('secure');

        abort_unless($disk->exists($path), Response::HTTP_NOT_FOUND);

        return $disk->response($path, null, [
            'Content-Type' => $mime,
            'Content-Disposition' => 'inline',
            // Private: the browser may reuse it briefly, but a shared cache
            // must never keep a beneficiary's photograph.
            'Cache-Control' => 'private, max-age=300',
        ]);
    }
}
